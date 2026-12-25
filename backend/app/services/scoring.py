from __future__ import annotations

import uuid
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.models.enums import ContractStatus, ContractType, DecisionTier
from app.models.site_planner import (
    CandidateScore,
    ContractLease,
    RubricCriterion,
    RubricVersion,
    SiteCandidate,
)

TWO_DP = Decimal("0.01")
FOUR_DP = Decimal("0.0001")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def compute_weighted_points(score_1_to_5: int, weight_points: Decimal) -> Decimal:
    """Calculate normalized weighted points for a single 1–5 criterion score."""
    if not (1 <= score_1_to_5 <= 5):
        raise ValueError(f"score_1_to_5 must be between 1 and 5, got {score_1_to_5}")
    return _q2((Decimal(score_1_to_5) / Decimal(5)) * weight_points)


def classify_decision_tier(
    score: Decimal | None,
    *,
    green_threshold: Decimal = Decimal("80.00"),
    amber_threshold: Decimal = Decimal("65.00"),
) -> DecisionTier:
    if score is None:
        return DecisionTier.UNSCORED
    if score >= green_threshold:
        return DecisionTier.GREEN
    if score >= amber_threshold:
        return DecisionTier.AMBER
    return DecisionTier.RED


@dataclass(frozen=True)
class ScoreCalculationResult:
    rubric_version_id: uuid.UUID
    scored_criteria_count: int
    total_criteria_count: int
    provisional_score: Decimal | None
    score_completeness_pct: Decimal
    final_score: Decimal | None
    decision_tier: DecisionTier


def calculate_normalized_scores(
    *,
    rubric_version_id: uuid.UUID,
    criteria_weights: dict[uuid.UUID, Decimal],
    scores_by_criterion: dict[uuid.UUID, int],
    green_threshold: Decimal = Decimal("80.00"),
    amber_threshold: Decimal = Decimal("65.00"),
) -> ScoreCalculationResult:
    """
    Pure deterministic 100-point rubric calculator:
      - weighted_i = (s_i / 5) * w_i
      - provisional_score = 100 * sum(weighted_i) / sum(w_i for scored)
      - score_completeness_pct = 100 * sum(w_i for scored) / sum(w_i for all)
      - final_score = sum(weighted_i) ONLY when completeness == 100.00%, else None
      - decision_tier: GREEN >= green_threshold, AMBER >= amber_threshold, RED < amber_threshold
    """
    total_weight = sum(criteria_weights.values(), Decimal(0))
    total_count = len(criteria_weights)

    scored_weight = Decimal(0)
    raw_weighted_sum = Decimal(0)
    scored_count = 0

    for crit_id, score_val in scores_by_criterion.items():
        if crit_id not in criteria_weights:
            continue
        weight = criteria_weights[crit_id]
        scored_weight += weight
        raw_weighted_sum += (Decimal(score_val) / Decimal(5)) * weight
        scored_count += 1

    if scored_count == 0 or scored_weight == 0 or total_weight == 0:
        return ScoreCalculationResult(
            rubric_version_id=rubric_version_id,
            scored_criteria_count=0,
            total_criteria_count=total_count,
            provisional_score=None,
            score_completeness_pct=ZERO,
            final_score=None,
            decision_tier=DecisionTier.UNSCORED,
        )

    completeness_pct = _q2((scored_weight / total_weight) * Decimal(100))
    provisional_score = _q2((Decimal(100) * raw_weighted_sum) / scored_weight)
    is_complete = scored_weight == total_weight and scored_count == total_count
    final_score = _q2(raw_weighted_sum) if is_complete else None

    effective_score = final_score if final_score is not None else provisional_score
    tier = classify_decision_tier(
        effective_score,
        green_threshold=green_threshold,
        amber_threshold=amber_threshold,
    )

    return ScoreCalculationResult(
        rubric_version_id=rubric_version_id,
        scored_criteria_count=scored_count,
        total_criteria_count=total_count,
        provisional_score=provisional_score,
        score_completeness_pct=completeness_pct,
        final_score=final_score,
        decision_tier=tier,
    )


async def get_active_rubric(db: AsyncSession) -> RubricVersion | None:
    stmt = (
        select(RubricVersion)
        .where(RubricVersion.is_active.is_(True))
        .order_by(RubricVersion.created_at.desc())
        .limit(1)
    )
    return await db.scalar(stmt)


async def recalculate_candidate_scores(
    db: AsyncSession, candidate: SiteCandidate
) -> ScoreCalculationResult:
    """Recompute and persist provisional_score, completeness, final_score, and decision_tier."""
    rubric: RubricVersion | None = None
    if candidate.rubric_version_id is not None:
        rubric = await db.get(RubricVersion, candidate.rubric_version_id)
    if rubric is None:
        rubric = await get_active_rubric(db)
    if rubric is None:
        raise ValueError("No active rubric version configured in database")

    candidate.rubric_version_id = rubric.id

    crit_rows = (
        await db.execute(
            select(RubricCriterion).where(RubricCriterion.rubric_version_id == rubric.id)
        )
    ).scalars().all()
    criteria_weights = {c.id: c.weight_points for c in crit_rows}

    score_rows = (
        await db.execute(
            select(CandidateScore).where(CandidateScore.candidate_id == candidate.id)
        )
    ).scalars().all()
    scores_by_crit = {s.criterion_id: int(s.score_1_to_5) for s in score_rows}

    calc = calculate_normalized_scores(
        rubric_version_id=rubric.id,
        criteria_weights=criteria_weights,
        scores_by_criterion=scores_by_crit,
        green_threshold=rubric.green_threshold,
        amber_threshold=rubric.amber_threshold,
    )

    candidate.provisional_score = calc.provisional_score
    candidate.score_completeness_pct = calc.score_completeness_pct
    candidate.final_score = calc.final_score
    candidate.decision_tier = calc.decision_tier
    await db.flush()
    return calc


@dataclass(frozen=True)
class CostDeltaBreakdown:
    currency_code: str
    extra_civil_capex: Decimal
    grid_tiein_capex: Decimal
    solar_bess_delta_capex: Decimal
    rent_36m_local: Decimal
    rent_source: str  # "LEASE_CONTRACT" | "ASKING_RENT" | "NONE"
    monthly_base_rent: Decimal | None
    rent_free_grace_months: int
    escalation_pct: Decimal | None
    escalation_interval_months: int | None
    cost_delta_3yr_local: Decimal
    cost_delta_3yr_usd: Decimal
    fx_rate_to_usd: Decimal


def compute_36_month_rent(
    *,
    monthly_base_rent: Decimal,
    rent_free_grace_months: int = 0,
    escalation_pct: Decimal | None = None,
    escalation_interval_months: int | None = None,
) -> Decimal:
    """
    Sum net monthly rent over 36 months (m = 1..36):
      - Months 1..grace are rent-free (0)
      - When escalation_pct > 0 and escalation_interval_months > 0,
        compound escalation steps apply every `escalation_interval_months`:
        steps = (m - 1) // escalation_interval_months
        rent_m = monthly_base_rent * (1 + escalation_pct / 100) ** steps
    """
    grace = max(0, int(rent_free_grace_months or 0))
    esc_pct = escalation_pct if escalation_pct is not None else Decimal(0)
    esc_interval = int(escalation_interval_months) if escalation_interval_months else 0

    total = Decimal(0)
    for month in range(1, 37):
        if month <= grace:
            continue
        if esc_pct > 0 and esc_interval > 0:
            steps = (month - 1) // esc_interval
            factor = (Decimal(1) + (esc_pct / Decimal(100))) ** steps
            total += monthly_base_rent * factor
        else:
            total += monthly_base_rent
    return _q2(total)


def calculate_3yr_cost_delta(
    *,
    currency_code: str,
    extra_civil: Decimal | None,
    grid_tiein: Decimal | None,
    solar_bess_delta: Decimal | None,
    asking_rent_monthly: Decimal | None,
    fx_rate_to_usd: Decimal | None = None,
    lease_monthly_rent: Decimal | None = None,
    lease_rent_free_grace_months: int | None = None,
    lease_escalation_pct: Decimal | None = None,
    lease_escalation_interval_months: int | None = None,
) -> CostDeltaBreakdown:
    """Pure deterministic 3-Year Site Cost Delta calculator in local currency + USD."""
    civil = _q2(extra_civil or ZERO)
    grid = _q2(grid_tiein or ZERO)
    solar = _q2(solar_bess_delta or ZERO)

    if lease_monthly_rent is not None:
        rent_source = "LEASE_CONTRACT"
        base_rent = _q2(lease_monthly_rent)
        grace = max(0, int(lease_rent_free_grace_months or 0))
        esc_pct = lease_escalation_pct
        esc_interval = lease_escalation_interval_months
        rent_36m = compute_36_month_rent(
            monthly_base_rent=base_rent,
            rent_free_grace_months=grace,
            escalation_pct=esc_pct,
            escalation_interval_months=esc_interval,
        )
    elif asking_rent_monthly is not None:
        rent_source = "ASKING_RENT"
        base_rent = _q2(asking_rent_monthly)
        grace = 0
        esc_pct = None
        esc_interval = None
        rent_36m = _q2(base_rent * Decimal(36))
    else:
        rent_source = "NONE"
        base_rent = None
        grace = 0
        esc_pct = None
        esc_interval = None
        rent_36m = ZERO

    if fx_rate_to_usd is not None and fx_rate_to_usd > 0:
        fx = fx_rate_to_usd.quantize(FOUR_DP, rounding=ROUND_HALF_UP)
    elif currency_code.upper() == "USD":
        fx = Decimal("1.0000")
    else:
        settings = get_settings()
        fx = Decimal(str(settings.default_fx_kes_per_usd)).quantize(
            FOUR_DP, rounding=ROUND_HALF_UP
        )

    total_local = _q2(civil + grid + solar + rent_36m)
    total_usd = _q2(total_local / fx)

    return CostDeltaBreakdown(
        currency_code=currency_code.upper(),
        extra_civil_capex=civil,
        grid_tiein_capex=grid,
        solar_bess_delta_capex=solar,
        rent_36m_local=rent_36m,
        rent_source=rent_source,
        monthly_base_rent=base_rent,
        rent_free_grace_months=grace,
        escalation_pct=esc_pct,
        escalation_interval_months=esc_interval,
        cost_delta_3yr_local=total_local,
        cost_delta_3yr_usd=total_usd,
        fx_rate_to_usd=fx,
    )


_CONTRACT_TYPE_PRIORITY = {
    ContractType.FULL_LEASE: 4,
    ContractType.CONDITIONAL_LEASE: 3,
    ContractType.HOST_SITE_REV_SHARE: 2,
    ContractType.LOI: 1,
}

_CONTRACT_STATUS_PRIORITY = {
    ContractStatus.ACTIVE: 4,
    ContractStatus.SIGNED_CONDITIONAL: 3,
    ContractStatus.IN_NEGOTIATION: 2,
    ContractStatus.DRAFT: 1,
}


async def select_effective_lease(
    db: AsyncSession, candidate_id: uuid.UUID
) -> ContractLease | None:
    contracts = (
        await db.execute(
            select(ContractLease).where(
                ContractLease.candidate_id == candidate_id,
                ContractLease.status.notin_(
                    [ContractStatus.EXPIRED, ContractStatus.TERMINATED]
                ),
                ContractLease.monthly_base_rent.is_not(None),
            )
        )
    ).scalars().all()
    if not contracts:
        return None
    contracts.sort(
        key=lambda c: (
            _CONTRACT_STATUS_PRIORITY.get(c.status, 0),
            _CONTRACT_TYPE_PRIORITY.get(c.contract_type, 0),
        ),
        reverse=True,
    )
    return contracts[0]


async def recalculate_candidate_cost_delta(
    db: AsyncSession, candidate: SiteCandidate, *, persist: bool = True
) -> CostDeltaBreakdown:
    lease = await select_effective_lease(db, candidate.id)
    breakdown = calculate_3yr_cost_delta(
        currency_code=candidate.currency_code or "KES",
        extra_civil=candidate.est_civil_capex_delta,
        grid_tiein=candidate.est_grid_tiein_capex,
        solar_bess_delta=candidate.est_solar_bess_delta,
        asking_rent_monthly=candidate.asking_rent_monthly,
        fx_rate_to_usd=candidate.fx_rate_to_usd,
        lease_monthly_rent=lease.monthly_base_rent if lease else None,
        lease_rent_free_grace_months=lease.rent_free_grace_months if lease else None,
        lease_escalation_pct=lease.escalation_pct if lease else None,
        lease_escalation_interval_months=lease.escalation_interval_months if lease else None,
    )
    if persist:
        has_any_financial_input = any(
            v is not None
            for v in (
                candidate.est_civil_capex_delta,
                candidate.est_grid_tiein_capex,
                candidate.est_solar_bess_delta,
                candidate.asking_rent_monthly,
                lease.monthly_base_rent if lease else None,
            )
        )
        if has_any_financial_input:
            candidate.cost_delta_3yr_local = breakdown.cost_delta_3yr_local
            candidate.cost_delta_3yr_usd = breakdown.cost_delta_3yr_usd
            candidate.fx_rate_to_usd = breakdown.fx_rate_to_usd
            await db.flush()
    return breakdown
