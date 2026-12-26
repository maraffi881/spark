from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.models.enums import (
    CandidateStage,
    KnockoutCheckResult,
    PermitCategory,
    RubricCategoryCode,
    SoilType,
)
from app.models.site_planner import (
    CandidateScore,
    ContractLease,
    KnockoutCheck,
    Organization,
    PermitUtilityTask,
    RubricCriterion,
    RubricVersion,
    SearchRing,
    SiteCandidate,
    TechnicalSiteSurvey,
)
from app.routers.contracts import compute_clause_warnings
from app.schemas.phase6 import (
    ComparisonMemoResponse,
    MemoCandidateSummary,
    MemoCategoryBreakdown,
)
from app.services.scoring import (
    get_active_rubric,
    recalculate_candidate_cost_delta,
    select_effective_lease,
)

logger = logging.getLogger(__name__)

GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models"

CATEGORY_META: list[tuple[RubricCategoryCode, str, float]] = [
    (RubricCategoryCode.DEMAND_ACCESS, "A. Rider Demand & Access", 30.0),
    (RubricCategoryCode.SOLAR_FOOTPRINT, "B. Solar & Physical Footprint", 25.0),
    (RubricCategoryCode.GRID_UTILITY, "C. Grid & Utility Readiness", 20.0),
    (RubricCategoryCode.COMMERCIAL_LEGAL, "D. Commercial & Legal Terms", 15.0),
    (RubricCategoryCode.ECOSYSTEM_PARTNER, "E. Ecosystem Partner Viability", 10.0),
]

CLAUSE_WARNING_LABELS: dict[str, str] = {
    "MISSING_PERMIT_ESCAPE_CLAUSE": "Missing KPLC/permit escape clause",
    "MISSING_ECOSYSTEM_SUBLETTING": "Missing Pumzika Zone ecosystem sub-letting right (café/repair/shower)",
    "MISSING_EQUIPMENT_REMOVAL_RIGHT": "Missing modular equipment removal right at lease exit",
}

MEMO_SYSTEM_PROMPT = """You are a senior infrastructure investment analyst at VoltBay, developing solar-assisted electric motorcycle (boda-boda) charging hubs with Pumzika Zone rider rest, café, and shower amenities in Nairobi, Kenya.
Given structured deterministic scoring, category strengths/weaknesses, 3-Year Site Cost Delta (KES & USD), Technical Site Survey (TSS) & KPLC utility findings, and lease/title risks for 2–5 competing candidate lots inside a single Search Ring, write a crisp, decision-ready 1-page executive investment memo in clean Markdown.

Requirements:
- Keep it concise (~450–650 words) so it fits cleanly on 1 printed page for a 10-minute leadership review.
- Never invent numbers, transformer IDs, rents, scores, or dates. Only cite exact figures from the supplied JSON.
- Explicitly compare Candidate A (top recommendation) vs. Candidate B (runner-up / backup) with exact score delta and 3-Year Cost Delta (KES & USD).
- Include these sections:
  1. Title & Metadata line (Search Ring, Rubric Version, Date)
  2. **Executive Recommendation** (2–3 crisp sentences naming the winner, backup, and headline tradeoff)
  3. **Score & 3-Year Cost Delta Snapshot** (compact Markdown table)
  4. **Head-to-Head: Winner vs. Runner-Up** (strengths/weaknesses by Category A–E & cost tradeoff)
  5. **Technical / KPLC & Legal Risk Matrix** (soil, transformer headroom, 3-phase distance, KPLC quote/status, Ardhisasa title, KYC, lease clause warnings, knockout waivers)
  6. **Decision & Immediate Next Steps** (3–4 concrete bullet actions with owners)
- If `pii_masked` is true, do not output landlord names or personal contact details."""


def _f(val: Decimal | float | None) -> float:
    if val is None:
        return 0.0
    return float(val)


def _fmt_kes(val: float) -> str:
    return f"KES {val:,.0f}"


def _fmt_usd(val: float) -> str:
    return f"${val:,.0f}"


def _mask_landlord(name: str | None, *, mask_pii: bool) -> str | None:
    if name is None:
        return None
    if mask_pii:
        return "REDACTED (Investor View)"
    return name


async def _load_rubric_for_ring(
    db: AsyncSession, candidates: list[SiteCandidate]
) -> tuple[RubricVersion | None, list[RubricCriterion]]:
    rubric_id = next((c.rubric_version_id for c in candidates if c.rubric_version_id), None)
    rubric = await db.get(RubricVersion, rubric_id) if rubric_id else None
    if rubric is None:
        rubric = await get_active_rubric(db)
    if rubric is None:
        return None, []
    criteria = (
        await db.execute(
            select(RubricCriterion)
            .where(RubricCriterion.rubric_version_id == rubric.id)
            .order_by(RubricCriterion.category_code.asc(), RubricCriterion.weight_points.desc())
        )
    ).scalars().all()
    return rubric, list(criteria)


async def build_comparison_summaries(
    db: AsyncSession,
    ring: SearchRing,
    *,
    candidate_ids: list[uuid.UUID] | None = None,
    mask_pii: bool = False,
) -> tuple[RubricVersion | None, list[MemoCandidateSummary]]:
    """Collect deterministic data bundles for 2–5 candidates inside the given Search Ring."""
    all_ring_candidates = (
        await db.execute(
            select(SiteCandidate).where(SiteCandidate.search_ring_id == ring.id)
        )
    ).scalars().all()
    by_id = {c.id: c for c in all_ring_candidates}

    if candidate_ids:
        unique_ids = list(dict.fromkeys(candidate_ids))
        missing = [str(cid) for cid in unique_ids if cid not in by_id]
        if missing:
            raise ValueError(
                f"Candidate(s) not found in Search Ring {ring.ring_code}: {', '.join(missing)}"
            )
        if not (2 <= len(unique_ids) <= 5):
            raise ValueError("Select between 2 and 5 candidates to generate a comparison memo")
        selected = [by_id[cid] for cid in unique_ids]
    else:
        non_gy = [c for c in all_ring_candidates if c.stage != CandidateStage.REJECTED_GRAVEYARD]
        pool = non_gy if len(non_gy) >= 2 else list(all_ring_candidates)
        pool.sort(
            key=lambda c: (
                1 if c.stage != CandidateStage.REJECTED_GRAVEYARD else 0,
                _f(c.final_score) if c.final_score is not None else _f(c.provisional_score),
                _f(c.score_completeness_pct),
            ),
            reverse=True,
        )
        selected = pool[:5]
        if len(selected) < 2:
            raise ValueError(
                f"Search Ring {ring.ring_code} has fewer than 2 candidates ({len(selected)}). "
                "Add at least 2 competing lots before generating a comparison memo."
            )

    rubric, criteria = await _load_rubric_for_ring(db, selected)
    crit_by_id = {c.id: c for c in criteria}

    selected_ids = [c.id for c in selected]

    # Batch load related records
    scores_rows = (
        await db.execute(
            select(CandidateScore).where(CandidateScore.candidate_id.in_(selected_ids))
        )
    ).scalars().all()
    scores_by_cand: dict[uuid.UUID, list[CandidateScore]] = {cid: [] for cid in selected_ids}
    for s in scores_rows:
        scores_by_cand[s.candidate_id].append(s)

    knockout_rows = (
        await db.execute(
            select(KnockoutCheck).where(KnockoutCheck.candidate_id.in_(selected_ids))
        )
    ).scalars().all()
    knockouts_by_cand: dict[uuid.UUID, list[KnockoutCheck]] = {cid: [] for cid in selected_ids}
    for k in knockout_rows:
        knockouts_by_cand[k.candidate_id].append(k)

    tss_rows = (
        await db.execute(
            select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id.in_(selected_ids))
        )
    ).scalars().all()
    tss_by_cand = {t.candidate_id: t for t in tss_rows}

    permit_rows = (
        await db.execute(
            select(PermitUtilityTask).where(PermitUtilityTask.candidate_id.in_(selected_ids))
        )
    ).scalars().all()
    permits_by_cand: dict[uuid.UUID, list[PermitUtilityTask]] = {cid: [] for cid in selected_ids}
    for p in permit_rows:
        permits_by_cand[p.candidate_id].append(p)

    # Contracts + landlord orgs
    contract_rows = (
        await db.execute(
            select(ContractLease).where(ContractLease.candidate_id.in_(selected_ids))
        )
    ).scalars().all()
    contracts_by_cand: dict[uuid.UUID, list[ContractLease]] = {cid: [] for cid in selected_ids}
    for ct in contract_rows:
        contracts_by_cand[ct.candidate_id].append(ct)

    org_ids = {
        oid
        for c in selected
        for oid in [c.landlord_org_id]
        if oid is not None
    } | {ct.landlord_org_id for ct in contract_rows if ct.landlord_org_id is not None}
    orgs_by_id: dict[uuid.UUID, Organization] = {}
    if org_ids:
        org_rows = (
            await db.execute(select(Organization).where(Organization.id.in_(org_ids)))
        ).scalars().all()
        orgs_by_id = {o.id: o for o in org_rows}

    # Build preliminary summaries (cost diff computed once all cost deltas known)
    draft_items: list[dict[str, Any]] = []
    for cand in selected:
        cost = await recalculate_candidate_cost_delta(db, cand, persist=False)
        cand_scores = scores_by_cand.get(cand.id, [])

        # Category breakdowns
        cat_earned: dict[RubricCategoryCode, float] = {code: 0.0 for code, _, _ in CATEGORY_META}
        cat_max: dict[RubricCategoryCode, float] = {code: 0.0 for code, _, _ in CATEGORY_META}
        for crit in criteria:
            cat_max[crit.category_code] += _f(crit.weight_points)
        for s in cand_scores:
            crit = crit_by_id.get(s.criterion_id)
            if crit is not None:
                cat_earned[crit.category_code] += _f(s.weighted_points)

        cat_breakdowns: list[MemoCategoryBreakdown] = []
        for code, label, default_max in CATEGORY_META:
            max_w = cat_max[code] if cat_max[code] > 0 else default_max
            earned = round(cat_earned[code], 2)
            attainment = round((earned / max_w) * 100.0, 1) if max_w > 0 else 0.0
            cat_breakdowns.append(
                MemoCategoryBreakdown(
                    category_code=code.value,
                    category_label=label,
                    earned_points=earned,
                    max_weight=round(max_w, 2),
                    attainment_pct=attainment,
                )
            )

        # Deterministic strengths & weaknesses
        scored_crit_pairs: list[tuple[float, str]] = []
        for s in cand_scores:
            crit = crit_by_id.get(s.criterion_id)
            if crit is not None:
                scored_crit_pairs.append((float(s.score_1_to_5), f"{crit.display_name} ({s.score_1_to_5}/5)"))
        scored_crit_pairs.sort(key=lambda x: x[0], reverse=True)
        strengths = [label for score, label in scored_crit_pairs if score >= 4][:3]
        if not strengths and cat_breakdowns:
            top_cats = sorted(cat_breakdowns, key=lambda c: c.attainment_pct, reverse=True)
            strengths = [
                f"{c.category_label} ({c.earned_points:.1f}/{c.max_weight:.0f})"
                for c in top_cats[:2]
                if c.earned_points > 0
            ]

        weaknesses = [label for score, label in reversed(scored_crit_pairs) if score <= 2][:3]
        if not weaknesses:
            weaknesses = [
                f"{c.category_label} ({c.attainment_pct:.0f}%)"
                for c in sorted(cat_breakdowns, key=lambda c: c.attainment_pct)[:2]
                if c.attainment_pct < 75.0 and c.earned_points > 0
            ]

        # TSS findings
        tss = tss_by_cand.get(cand.id)
        tss_warnings: list[str] = []
        if tss is not None:
            if tss.soil_type == SoilType.BLACK_COTTON:
                tss_warnings.append("Black Cotton soil requires deeper slab/foundation civil works")
            if tss.distance_to_3phase_m is not None and tss.distance_to_3phase_m > 100:
                tss_warnings.append(f"3-phase line is {tss.distance_to_3phase_m} m away (>100 m)")
            if tss.transformer_headroom_kva is not None and _f(tss.transformer_headroom_kva) < 60:
                tss_warnings.append(
                    f"Low transformer headroom ({_f(tss.transformer_headroom_kva):.0f} kVA)"
                )
        tss_summary: dict[str, Any] = {
            "present": tss is not None,
            "status": tss.tss_status.value if tss else "NOT_STARTED",
            "kplc_transformer_id": tss.kplc_transformer_id if tss else None,
            "distance_to_3phase_m": tss.distance_to_3phase_m if tss else None,
            "transformer_headroom_kva": _f(tss.transformer_headroom_kva)
            if tss and tss.transformer_headroom_kva is not None
            else None,
            "soil_type": tss.soil_type.value if tss and tss.soil_type else None,
            "planned_charging_bays": tss.planned_charging_bays if tss else None,
            "planned_solar_kwp": _f(tss.planned_solar_kwp)
            if tss and tss.planned_solar_kwp is not None
            else None,
            "planned_bess_kwh": _f(tss.planned_bess_kwh)
            if tss and tss.planned_bess_kwh is not None
            else None,
            "warnings": tss_warnings,
        }

        # KPLC & Permits findings
        cand_permits = permits_by_cand.get(cand.id, [])
        kplc_task = next(
            (p for p in cand_permits if p.category == PermitCategory.DSO_GRID_INTERCONNECTION),
            None,
        )
        blocked_permits = [
            f"{p.authority_name}: {p.blocker_notes or p.status.value}"
            for p in cand_permits
            if p.status.value in ("BLOCKED", "REJECTED")
        ]
        kplc_summary: dict[str, Any] = {
            "task_present": kplc_task is not None,
            "status": kplc_task.status.value if kplc_task else "NOT_STARTED",
            "reference_number": kplc_task.reference_number if kplc_task else None,
            "quoted_fee_amount": _f(kplc_task.quoted_fee_amount)
            if kplc_task and kplc_task.quoted_fee_amount is not None
            else None,
            "due_or_expiry_date": kplc_task.due_or_expiry_date.isoformat()
            if kplc_task and kplc_task.due_or_expiry_date
            else None,
            "blocker_notes": kplc_task.blocker_notes if kplc_task else None,
            "permits_approved_count": sum(1 for p in cand_permits if p.status.value == "APPROVED"),
            "permits_total_count": len(cand_permits),
            "blocked_permits": blocked_permits,
        }

        # Lease & KYC risks
        effective_lease = await select_effective_lease(db, cand.id)
        if effective_lease is None and contracts_by_cand.get(cand.id):
            effective_lease = contracts_by_cand[cand.id][0]
        landlord_org = None
        if effective_lease and effective_lease.landlord_org_id:
            landlord_org = orgs_by_id.get(effective_lease.landlord_org_id)
        elif cand.landlord_org_id:
            landlord_org = orgs_by_id.get(cand.landlord_org_id)

        lease_risks: list[str] = []
        ardhisasa_ok = bool(effective_lease and effective_lease.ardhisasa_title_verified)
        if effective_lease is None:
            lease_risks.append("No LOI or lease draft recorded yet")
        else:
            if not ardhisasa_ok:
                lease_risks.append("Ardhisasa title search not yet verified")
            for warn_code in compute_clause_warnings(effective_lease):
                lease_risks.append(CLAUSE_WARNING_LABELS.get(warn_code, warn_code))
        if landlord_org is None:
            lease_risks.append("No landlord organization linked (KYC missing)")
        elif landlord_org.kyc_status.value != "VERIFIED":
            lease_risks.append(f"Landlord KYC status is {landlord_org.kyc_status.value}")

        waived_rules = [
            k.rule_code.value
            for k in knockouts_by_cand.get(cand.id, [])
            if k.result == KnockoutCheckResult.WAIVED_BY_ADMIN
        ]
        failed_rules = [
            k.rule_code.value
            for k in knockouts_by_cand.get(cand.id, [])
            if k.result == KnockoutCheckResult.FAIL
        ]
        if waived_rules:
            lease_risks.append(f"Admin knockout waiver(s): {', '.join(waived_rules)}")
        if failed_rules:
            lease_risks.append(f"Failed knockout(s): {', '.join(failed_rules)}")

        if cand.final_score is not None:
            score_type = "FINAL"
            effective_score = round(_f(cand.final_score), 2)
        elif cand.provisional_score is not None:
            score_type = "PROVISIONAL"
            effective_score = round(_f(cand.provisional_score), 2)
        else:
            score_type = "UNSCORED"
            effective_score = None

        draft_items.append(
            {
                "candidate_id": cand.id,
                "candidate_code": cand.candidate_code,
                "name": cand.name,
                "stage": cand.stage.value,
                "knockout_status": cand.knockout_status.value,
                "decision_tier": cand.decision_tier.value,
                "score_type": score_type,
                "effective_score": effective_score,
                "completeness_pct": round(_f(cand.score_completeness_pct), 1),
                "cost_delta_3yr_local": round(_f(cost.cost_delta_3yr_local), 2),
                "cost_delta_3yr_usd": round(_f(cost.cost_delta_3yr_usd), 2),
                "currency_code": cost.currency_code,
                "rent_source": cost.rent_source,
                "monthly_base_rent": round(_f(cost.monthly_base_rent), 2)
                if cost.monthly_base_rent is not None
                else None,
                "rent_free_grace_months": cost.rent_free_grace_months,
                "escalation_pct": round(_f(cost.escalation_pct), 2)
                if cost.escalation_pct is not None
                else None,
                "usable_area_sqm": round(_f(cand.usable_area_sqm), 1)
                if cand.usable_area_sqm is not None
                else None,
                "strengths": strengths,
                "weaknesses": weaknesses,
                "categories": cat_breakdowns,
                "tss_summary": tss_summary,
                "kplc_summary": kplc_summary,
                "lease_risks": lease_risks,
                "ardhisasa_title_verified": ardhisasa_ok,
                "landlord_kyc_status": landlord_org.kyc_status.value if landlord_org else None,
                "landlord_name": _mask_landlord(
                    landlord_org.name if landlord_org else None, mask_pii=mask_pii
                ),
            }
        )

    # Sort non-graveyard first, then highest effective score, then lowest 3-yr cost
    draft_items.sort(
        key=lambda d: (
            1 if d["stage"] != CandidateStage.REJECTED_GRAVEYARD.value else 0,
            d["effective_score"] if d["effective_score"] is not None else -1.0,
            -d["cost_delta_3yr_local"],
        ),
        reverse=True,
    )

    positive_costs_local = [d["cost_delta_3yr_local"] for d in draft_items if d["cost_delta_3yr_local"] > 0]
    positive_costs_usd = [d["cost_delta_3yr_usd"] for d in draft_items if d["cost_delta_3yr_usd"] > 0]
    min_local = min(positive_costs_local) if positive_costs_local else 0.0
    min_usd = min(positive_costs_usd) if positive_costs_usd else 0.0

    summaries = [
        MemoCandidateSummary(
            **d,
            cost_vs_lowest_local=round(d["cost_delta_3yr_local"] - min_local, 2)
            if d["cost_delta_3yr_local"] > 0
            else 0.0,
            cost_vs_lowest_usd=round(d["cost_delta_3yr_usd"] - min_usd, 2)
            if d["cost_delta_3yr_usd"] > 0
            else 0.0,
        )
        for d in draft_items
    ]
    return rubric, summaries


def render_comparison_memo_fallback(
    *,
    ring: SearchRing,
    rubric_version: str | None,
    summaries: list[MemoCandidateSummary],
    generated_at: datetime,
    pii_masked: bool = False,
) -> str:
    """Deterministic 1-page executive investment memo fallback (zero external API dependency)."""
    top = summaries[0]
    runner_up = summaries[1]
    score_gap = (
        round((top.effective_score or 0.0) - (runner_up.effective_score or 0.0), 2)
        if top.effective_score is not None and runner_up.effective_score is not None
        else None
    )
    cost_gap_local = round(top.cost_delta_3yr_local - runner_up.cost_delta_3yr_local, 2)
    cost_gap_usd = round(top.cost_delta_3yr_usd - runner_up.cost_delta_3yr_usd, 2)

    lines: list[str] = [
        f"# Executive Site Selection Memo — {ring.ring_code}: {ring.name}",
        (
            f"**Region:** {ring.city_county} ({ring.country_code}) | "
            f"**Rubric:** {rubric_version or 'active'} | "
            f"**Generated:** {generated_at.strftime('%d %b %Y %H:%M UTC')} | "
            f"**Candidates Compared:** {len(summaries)}"
            + (" | **PII Masked:** Investor View" if pii_masked else "")
        ),
        "",
        "## 1. Executive Recommendation",
    ]

    top_score_str = (
        f"{top.effective_score:.2f}/100 ({top.decision_tier}, {top.score_type.title()})"
        if top.effective_score is not None
        else f"Unscored ({top.completeness_pct:.0f}% complete)"
    )
    ru_score_str = (
        f"{runner_up.effective_score:.2f}/100 ({runner_up.decision_tier}, {runner_up.score_type.title()})"
        if runner_up.effective_score is not None
        else f"Unscored ({runner_up.completeness_pct:.0f}% complete)"
    )

    if score_gap is not None:
        lead_phrase = (
            f"outscores runner-up **{runner_up.candidate_code} ({runner_up.name})** by **+{score_gap:.2f} pts**"
            if score_gap > 0
            else f"ties runner-up **{runner_up.candidate_code} ({runner_up.name})** on total score"
        )
    else:
        lead_phrase = f"ranks ahead of **{runner_up.candidate_code} ({runner_up.name})** on pipeline readiness"

    if cost_gap_local > 0:
        cost_phrase = (
            f"at a **{_fmt_kes(cost_gap_local)} ({_fmt_usd(cost_gap_usd)}) higher** 3-year total site cost"
        )
    elif cost_gap_local < 0:
        cost_phrase = (
            f"while **saving {_fmt_kes(abs(cost_gap_local))} ({_fmt_usd(abs(cost_gap_usd))})** over 3 years"
        )
    else:
        cost_phrase = "at **cost parity** over 3 years"

    lines.append(
        f"**Advance {top.candidate_code} ({top.name})** as primary candidate — scoring **{top_score_str}**, "
        f"it {lead_phrase} {cost_phrase}. "
        f"Retain **{runner_up.candidate_code} ({runner_up.name})** ({ru_score_str}) as active negotiation "
        f"leverage / `RESERVE_BACKUP` until Ardhisasa title, KPLC quote, and conditional lease clauses clear."
    )

    lines.extend(
        [
            "",
            "## 2. Score & 3-Year Site Cost Delta Snapshot",
            "",
            "| Candidate | Stage / KO | Score (Completeness) | Tier | 3-Yr Cost (KES) | 3-Yr Cost (USD) | vs. Lowest |",
            "| :--- | :--- | :--- | :--- | ---: | ---: | ---: |",
        ]
    )
    for c in summaries:
        sc_text = (
            f"{c.effective_score:.2f} ({c.completeness_pct:.0f}%)"
            if c.effective_score is not None
            else f"— ({c.completeness_pct:.0f}%)"
        )
        vs_low = (
            "Baseline"
            if c.cost_vs_lowest_local <= 0
            else f"+{_fmt_kes(c.cost_vs_lowest_local)} (+{_fmt_usd(c.cost_vs_lowest_usd)})"
        )
        lines.append(
            f"| **{c.candidate_code}** {c.name} | {c.stage} / {c.knockout_status} | {sc_text} | {c.decision_tier} | "
            f"{_fmt_kes(c.cost_delta_3yr_local)} | {_fmt_usd(c.cost_delta_3yr_usd)} | {vs_low} |"
        )

    lines.extend(
        [
            "",
            f"## 3. Head-to-Head: {top.candidate_code} vs. {runner_up.candidate_code}",
            "",
            "| Dimension | " + f"{top.candidate_code} (Primary) | {runner_up.candidate_code} (Backup) |",
            "| :--- | :--- | :--- |",
        ]
    )
    for idx, cat_top in enumerate(top.categories):
        cat_ru = runner_up.categories[idx]
        lines.append(
            f"| {cat_top.category_label} | {cat_top.earned_points:.2f} / {cat_top.max_weight:.0f} "
            f"({cat_top.attainment_pct:.0f}%) | {cat_ru.earned_points:.2f} / {cat_ru.max_weight:.0f} "
            f"({cat_ru.attainment_pct:.0f}%) |"
        )

    lines.extend(
        [
            "",
            f"- **{top.candidate_code} Strengths:** "
            + ("; ".join(top.strengths) if top.strengths else "Pending full scoring")
            + ".",
            f"- **{top.candidate_code} Watch-outs:** "
            + ("; ".join(top.weaknesses) if top.weaknesses else "None flagged in scored criteria")
            + ".",
            f"- **{runner_up.candidate_code} Strengths:** "
            + ("; ".join(runner_up.strengths) if runner_up.strengths else "Pending full scoring")
            + ".",
            f"- **{runner_up.candidate_code} Watch-outs:** "
            + ("; ".join(runner_up.weaknesses) if runner_up.weaknesses else "None flagged in scored criteria")
            + ".",
            "",
            "## 4. Technical / KPLC & Legal Risk Matrix",
            "",
            "| Candidate | TSS & Grid / KPLC Findings | Title, KYC & Lease Risks |",
            "| :--- | :--- | :--- |",
        ]
    )
    for c in summaries:
        tss = c.tss_summary
        kplc = c.kplc_summary
        tech_bits: list[str] = [f"TSS: {tss['status']}"]
        if tss.get("kplc_transformer_id"):
            tech_bits.append(f"Tx `{tss['kplc_transformer_id']}`")
        if tss.get("distance_to_3phase_m") is not None:
            tech_bits.append(f"3-ph {tss['distance_to_3phase_m']} m")
        if tss.get("transformer_headroom_kva") is not None:
            tech_bits.append(f"{tss['transformer_headroom_kva']:.0f} kVA")
        if tss.get("soil_type"):
            tech_bits.append(f"Soil: {tss['soil_type']}")
        tech_bits.append(f"KPLC: {kplc['status']}")
        if kplc.get("quoted_fee_amount") is not None:
            tech_bits.append(f"Fee {_fmt_kes(kplc['quoted_fee_amount'])}")
        if kplc.get("due_or_expiry_date"):
            tech_bits.append(f"Exp {kplc['due_or_expiry_date']}")
        if tss.get("warnings"):
            tech_bits.extend(tss["warnings"])
        if kplc.get("blocked_permits"):
            tech_bits.extend(kplc["blocked_permits"])

        legal_bits: list[str] = [
            f"Ardhisasa: {'Verified' if c.ardhisasa_title_verified else 'Pending'}",
            f"KYC: {c.landlord_kyc_status or 'MISSING'}",
        ]
        for risk in c.lease_risks:
            if not risk.startswith("Ardhisasa") and not risk.startswith("Landlord KYC"):
                legal_bits.append(risk)

        lines.append(
            f"| **{c.candidate_code}** | {'; '.join(tech_bits)} | {'; '.join(legal_bits)} |"
        )

    lines.extend(
        [
            "",
            "## 5. Recommended Decision & Next Steps",
            f"1. **Acquisition Mgr:** Confirm conditional terms on **{top.candidate_code}** (rent-free grace period & KPLC escape clause) and keep **{runner_up.candidate_code}** warm until Site Lock 4A.",
            f"2. **Technical Engineer:** Validate KPLC 3-phase transformer headroom and civil/soil assumptions for **{top.candidate_code}** ({top.tss_summary['status']}).",
            f"3. **Legal & Permitting:** Close open title/KYC items (Ardhisasa: {'Verified' if top.ardhisasa_title_verified else 'Pending'}, KYC: {top.landlord_kyc_status or 'MISSING'}) and track KPLC/EPRA/NEMA approvals.",
            "4. **Leadership (Admin):** Issue Stage 4B NTP only after 100% rubric completeness, approved TSS, signed lease, and mandatory permits clear.",
        ]
    )

    return "\n".join(lines).strip()


async def generate_executive_comparison_memo(
    db: AsyncSession,
    ring: SearchRing,
    *,
    candidate_ids: list[uuid.UUID] | None = None,
    mask_pii: bool = False,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> ComparisonMemoResponse:
    cfg = settings or get_settings()
    rubric, summaries = await build_comparison_summaries(
        db,
        ring,
        candidate_ids=candidate_ids,
        mask_pii=mask_pii,
    )
    now = datetime.now(UTC)
    top = summaries[0]
    runner_up = summaries[1]

    api_key = (cfg.gemini_api_key or "").strip()
    provider = "template_fallback"
    model_used: str | None = None
    fallback_reason: str | None = None
    memo_md = ""

    if api_key:
        context_payload = {
            "search_ring": {
                "ring_code": ring.ring_code,
                "name": ring.name,
                "city_county": ring.city_county,
                "country_code": ring.country_code,
                "status": ring.status.value,
                "target_monthly_rent_cap": _f(ring.target_monthly_rent_cap)
                if ring.target_monthly_rent_cap is not None
                else None,
            },
            "rubric_version": rubric.version_label if rubric else None,
            "generated_at_utc": now.isoformat(),
            "pii_masked": mask_pii,
            "candidates": [s.model_dump(mode="json") for s in summaries],
        }
        url = f"{GEMINI_API_BASE}/{cfg.gemini_model}:generateContent"
        request_body = {
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": MEMO_SYSTEM_PROMPT},
                        {"text": f"Structured Comparison Data:\n{json.dumps(context_payload, indent=2)}"},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.2,
                "maxOutputTokens": 1800,
            },
        }
        try:
            if http_client is not None:
                resp = await http_client.post(
                    url, params={"key": api_key}, json=request_body, timeout=25.0
                )
            else:
                async with httpx.AsyncClient(timeout=25.0) as client:
                    resp = await client.post(url, params={"key": api_key}, json=request_body)
            resp.raise_for_status()
            body = resp.json()
            candidates_resp = body.get("candidates") or []
            if not candidates_resp:
                raise ValueError("Gemini returned no candidates")
            parts = candidates_resp[0].get("content", {}).get("parts") or []
            text = "".join(str(p.get("text", "")) for p in parts).strip()
            if not text:
                raise ValueError("Gemini returned empty memo text")
            memo_md = text
            provider = "gemini"
            model_used = cfg.gemini_model
        except Exception as exc:  # noqa: BLE001
            logger.warning("Gemini comparison memo failed; using deterministic template: %s", exc)
            fallback_reason = (
                f"Gemini unavailable ({type(exc).__name__}); used deterministic template fallback"
            )
    else:
        fallback_reason = "GEMINI_API_KEY not configured; used deterministic template fallback"

    if not memo_md:
        memo_md = render_comparison_memo_fallback(
            ring=ring,
            rubric_version=rubric.version_label if rubric else None,
            summaries=summaries,
            generated_at=now,
            pii_masked=mask_pii,
        )

    return ComparisonMemoResponse(
        search_ring_id=ring.id,
        ring_code=ring.ring_code,
        ring_name=ring.name,
        city_county=ring.city_county,
        rubric_version=rubric.version_label if rubric else None,
        generated_at=now,
        provider=provider,
        model=model_used,
        fallback_reason=fallback_reason,
        recommended_candidate_id=top.candidate_id,
        recommended_candidate_code=top.candidate_code,
        runner_up_candidate_code=runner_up.candidate_code,
        pii_masked=mask_pii,
        memo_markdown=memo_md,
        candidates=summaries,
    )
