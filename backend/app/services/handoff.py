from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    PermitStatus,
    TssStatus,
)
from app.models.site_planner import (
    ContractLease,
    InventoryHandoffSnapshot,
    OperationalSiteMirror,
    Organization,
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
    SiteMedia,
    TechnicalSiteSurvey,
    User,
)
from app.services.audit import to_json_safe
from app.services.spatial import extract_lng_lat, to_geojson_geometry
from app.services.stage_gate import _verify_knockouts_passed

CITY_ABBR_MAP = {
    "nairobi": "NBO",
    "mombasa": "MBA",
    "kisumu": "KSM",
    "nakuru": "NKR",
    "eldoret": "ELD",
    "thika": "THK",
    "kampala": "KLA",
    "kigali": "KGL",
    "dar es salaam": "DAR",
}


def media_filename_from_key(storage_key: str) -> str:
    """Extract the human-readable filename stored at the end of a vault storage key."""
    return storage_key.rsplit("/", 1)[-1] or storage_key


def _city_code(city_county: str) -> str:
    normalized = (city_county or "").strip().lower()
    if normalized in CITY_ABBR_MAP:
        return CITY_ABBR_MAP[normalized]
    letters = re.sub(r"[^A-Za-z]", "", normalized).upper()
    return (letters[:3] or "CTY").ljust(3, "X")


async def generate_next_inventory_site_id(db: AsyncSession, ring: SearchRing) -> str:
    """Generate the next unique operational site ID such as SPARK-KE-NBO-002."""
    country = (ring.country_code or "KE").strip().upper()
    city = _city_code(ring.city_county)
    prefix = f"SPARK-{country}-{city}-"

    existing_mirror = (
        await db.execute(
            select(OperationalSiteMirror.inventory_site_id).where(
                OperationalSiteMirror.inventory_site_id.like(f"{prefix}%")
            )
        )
    ).scalars().all()
    existing_snaps = (
        await db.execute(
            select(InventoryHandoffSnapshot.inventory_site_id).where(
                InventoryHandoffSnapshot.inventory_site_id.like(f"{prefix}%")
            )
        )
    ).scalars().all()

    max_num = 0
    for code in (*existing_mirror, *existing_snaps):
        suffix = code[len(prefix) :]
        if suffix.isdigit():
            max_num = max(max_num, int(suffix))
    return f"{prefix}{max_num + 1:03d}"


@dataclass(frozen=True)
class GateCheckResult:
    key: str
    label: str
    passed: bool
    detail: str


@dataclass(frozen=True)
class NtpReadinessEvaluation:
    ready: bool
    already_graduated: bool
    checks: list[GateCheckResult]
    gate_failures: list[str]
    mandatory_permits_total: int
    mandatory_permits_approved: int
    tss: TechnicalSiteSurvey | None
    signed_lease: ContractLease | None
    landlord: Organization | None
    permits: list[PermitUtilityTask]
    siblings: list[SiteCandidate]


async def evaluate_ntp_readiness(
    db: AsyncSession, candidate: SiteCandidate
) -> NtpReadinessEvaluation:
    """Single source of truth for Stage 4B Ready-to-Build (NTP) & Inventory Handoff gates."""
    checks: list[GateCheckResult] = []
    failures: list[str] = []

    existing_snap = await db.scalar(
        select(InventoryHandoffSnapshot).where(
            InventoryHandoffSnapshot.candidate_id == candidate.id
        )
    )
    already_graduated = existing_snap is not None

    # 1. Stage 0 Knockouts
    ko_reasons = await _verify_knockouts_passed(db, candidate)
    ko_ok = len(ko_reasons) == 0
    checks.append(
        GateCheckResult(
            key="knockouts_passed",
            label="Stage 0 Hard Knockouts (7/7)",
            passed=ko_ok,
            detail="All 7 hard knockout checks PASS or WAIVED_BY_ADMIN."
            if ko_ok
            else "; ".join(ko_reasons),
        )
    )
    if not ko_ok:
        failures.extend(ko_reasons)

    # 2. 100% Rubric Final Score (non-Red)
    score_ok = (
        candidate.final_score is not None
        and (candidate.score_completeness_pct or Decimal(0)) >= Decimal(100)
        and candidate.decision_tier in (DecisionTier.GREEN, DecisionTier.AMBER)
    )
    score_detail = (
        f"Final Score {candidate.final_score} ({candidate.decision_tier.value}, 100% complete)."
        if score_ok
        else (
            f"100% rubric score (GREEN or AMBER) required "
            f"(completeness={candidate.score_completeness_pct or 0}%, tier={candidate.decision_tier.value})."
        )
    )
    checks.append(
        GateCheckResult(
            key="score_complete",
            label="100% Final Rubric Score",
            passed=score_ok,
            detail=score_detail,
        )
    )
    if not score_ok:
        failures.append(score_detail)

    # 3. Technical Site Survey (TSS) Approved
    tss = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate.id)
    )
    tss_ok = tss is not None and tss.tss_status == TssStatus.APPROVED
    tss_detail = (
        f"TSS approved (Transformer: {tss.kplc_transformer_id or 'recorded'}, "
        f"{tss.planned_charging_bays or '—'} bays)."
        if tss_ok
        else (
            "Technical Site Survey (TSS) has not been created yet."
            if tss is None
            else f"TSS status is {tss.tss_status.value}; must be APPROVED."
        )
    )
    checks.append(
        GateCheckResult(
            key="tss_approved",
            label="Technical Site Survey (TSS) Approved",
            passed=tss_ok,
            detail=tss_detail,
        )
    )
    if not tss_ok:
        failures.append(tss_detail)

    # 4 & 5. Lease Signed + Ardhisasa Title Verified
    contracts = (
        await db.execute(
            select(ContractLease).where(ContractLease.candidate_id == candidate.id)
        )
    ).scalars().all()

    signed_candidates = [
        c
        for c in contracts
        if c.contract_type
        in (
            ContractType.CONDITIONAL_LEASE,
            ContractType.FULL_LEASE,
            ContractType.HOST_SITE_REV_SHARE,
        )
        and c.status in (ContractStatus.SIGNED_CONDITIONAL, ContractStatus.ACTIVE)
    ]
    signed_candidates.sort(
        key=lambda c: (
            1 if c.ardhisasa_title_verified else 0,
            1 if c.status == ContractStatus.ACTIVE else 0,
            1 if c.contract_type == ContractType.FULL_LEASE else 0,
        ),
        reverse=True,
    )
    signed_lease = signed_candidates[0] if signed_candidates else None
    lease_ok = signed_lease is not None
    lease_detail = (
        f"{signed_lease.contract_type.value} ({signed_lease.status.value}) executed."
        if lease_ok
        else "A signed Conditional Lease, Full Lease, or Host-Site Agreement (SIGNED_CONDITIONAL / ACTIVE) is required."
    )
    checks.append(
        GateCheckResult(
            key="lease_signed",
            label="Lease Executed (Conditional / Active)",
            passed=lease_ok,
            detail=lease_detail,
        )
    )
    if not lease_ok:
        failures.append(lease_detail)

    ardhisasa_ok = any(c.ardhisasa_title_verified for c in signed_candidates)
    ardhisasa_detail = (
        f"Ardhisasa title verified on {signed_lease.title_search_date.isoformat()}."
        if (ardhisasa_ok and signed_lease and signed_lease.title_search_date)
        else (
            "Ardhisasa title verified on signed lease."
            if ardhisasa_ok
            else "Signed lease must have Ardhisasa title verification confirmed."
        )
    )
    checks.append(
        GateCheckResult(
            key="ardhisasa_verified",
            label="Ardhisasa Title Verified",
            passed=ardhisasa_ok,
            detail=ardhisasa_detail,
        )
    )
    if not ardhisasa_ok:
        failures.append(ardhisasa_detail)

    # 6. Mandatory Regulatory & Utility Permits Approved
    permits = list(
        (
            await db.execute(
                select(PermitUtilityTask).where(PermitUtilityTask.candidate_id == candidate.id)
            )
        ).scalars().all()
    )
    mandatory = [p for p in permits if p.is_mandatory_for_ntp]
    approved_mandatory = [p for p in mandatory if p.status == PermitStatus.APPROVED]

    if not mandatory:
        permits_ok = False
        permits_detail = (
            "No mandatory regulatory/utility permits tracked. Provision the Kenya starter checklist "
            "and approve all mandatory permits before NTP."
        )
    elif len(approved_mandatory) < len(mandatory):
        incomplete = [
            f"{p.category.value} ({p.status.value})"
            for p in mandatory
            if p.status != PermitStatus.APPROVED
        ]
        permits_ok = False
        permits_detail = (
            f"{len(approved_mandatory)}/{len(mandatory)} mandatory permits approved. "
            f"Incomplete: {', '.join(incomplete)}."
        )
    else:
        permits_ok = True
        permits_detail = f"All {len(mandatory)}/{len(mandatory)} mandatory permits APPROVED."

    checks.append(
        GateCheckResult(
            key="mandatory_permits_approved",
            label="All Mandatory Permits Approved",
            passed=permits_ok,
            detail=permits_detail,
        )
    )
    if not permits_ok:
        failures.append(permits_detail)

    # Landlord org (informational for snapshot; surfaced in checklist)
    landlord: Organization | None = None
    if candidate.landlord_org_id is not None:
        landlord = await db.get(Organization, candidate.landlord_org_id)

    # Sibling candidates in the same ring that can be moved to RESERVE_BACKUP
    siblings = list(
        (
            await db.execute(
                select(SiteCandidate).where(
                    SiteCandidate.search_ring_id == candidate.search_ring_id,
                    SiteCandidate.id != candidate.id,
                    SiteCandidate.stage.notin_(
                        [
                            CandidateStage.REJECTED_GRAVEYARD,
                            CandidateStage.GRADUATED_TO_INVENTORY,
                            CandidateStage.RESERVE_BACKUP,
                        ]
                    ),
                )
            )
        ).scalars().all()
    )

    return NtpReadinessEvaluation(
        ready=len(failures) == 0 and not already_graduated,
        already_graduated=already_graduated,
        checks=checks,
        gate_failures=failures,
        mandatory_permits_total=len(mandatory),
        mandatory_permits_approved=len(approved_mandatory),
        tss=tss,
        signed_lease=signed_lease,
        landlord=landlord,
        permits=permits,
        siblings=siblings,
    )


def build_immutable_snapshot_payload(
    *,
    inventory_site_id: str,
    candidate: SiteCandidate,
    ring: SearchRing,
    readiness: NtpReadinessEvaluation,
    media_rows: list[SiteMedia],
    issued_by: User,
    issued_at: datetime,
    notes: str | None,
    siblings_moved: list[str],
) -> dict[str, Any]:
    """Assemble the canonical immutable Inventory Handoff Snapshot JSON with SHA-256 hash."""
    lng, lat = extract_lng_lat(candidate.location_point)
    tss = readiness.tss
    lease = readiness.signed_lease
    landlord = readiness.landlord

    core_payload: dict[str, Any] = {
        "schema_version": "1.0",
        "inventory_site_id": inventory_site_id,
        "generated_at": issued_at.isoformat(),
        "ntp": {
            "issued_by_user_id": str(issued_by.id),
            "issued_by_name": issued_by.full_name,
            "issued_by_email": issued_by.email,
            "issued_at": issued_at.isoformat(),
            "notes": notes,
        },
        "search_ring": {
            "id": str(ring.id),
            "ring_code": ring.ring_code,
            "name": ring.name,
            "country_code": ring.country_code,
            "city_county": ring.city_county,
            "radius_meters": ring.radius_meters,
        },
        "candidate": {
            "id": str(candidate.id),
            "candidate_code": candidate.candidate_code,
            "name": candidate.name,
            "lat": lat,
            "lng": lng,
            "parcel_polygon": to_geojson_geometry(candidate.parcel_polygon),
            "address_description": candidate.address_description,
            "parcel_lr_number": candidate.parcel_lr_number,
            "usable_area_sqm": candidate.usable_area_sqm,
            "is_host_site_partner": candidate.is_host_site_partner,
            "provisional_score": candidate.provisional_score,
            "score_completeness_pct": candidate.score_completeness_pct,
            "final_score": candidate.final_score,
            "decision_tier": candidate.decision_tier.value,
            "currency_code": candidate.currency_code,
            "cost_delta_3yr_local": candidate.cost_delta_3yr_local,
            "cost_delta_3yr_usd": candidate.cost_delta_3yr_usd,
            "fx_rate_to_usd": candidate.fx_rate_to_usd,
            "auto_enrichment_json": candidate.auto_enrichment_json,
        },
        "landlord": (
            {
                "id": str(landlord.id),
                "name": landlord.name,
                "org_type": landlord.org_type.value,
                "tax_or_reg_id": landlord.tax_or_reg_id,
                "kyc_status": landlord.kyc_status.value,
                "primary_contact_name": landlord.primary_contact_name,
                "primary_phone_e164": landlord.primary_phone_e164,
                "primary_email": landlord.primary_email,
            }
            if landlord is not None
            else None
        ),
        "tss": (
            {
                "id": str(tss.id),
                "survey_date": tss.survey_date.isoformat() if tss.survey_date else None,
                "tss_status": tss.tss_status.value,
                "kplc_transformer_id": tss.kplc_transformer_id,
                "distance_to_3phase_m": tss.distance_to_3phase_m,
                "transformer_headroom_kva": tss.transformer_headroom_kva,
                "soil_type": tss.soil_type.value if tss.soil_type else None,
                "drainage_plan": tss.drainage_plan,
                "planned_charging_bays": tss.planned_charging_bays,
                "planned_solar_kwp": tss.planned_solar_kwp,
                "planned_bess_kwh": tss.planned_bess_kwh,
                "ecosystem_stalls_json": tss.ecosystem_stalls_json,
                "binding_capex_civil": tss.binding_capex_civil,
                "binding_capex_grid": tss.binding_capex_grid,
                "binding_capex_solar_power": tss.binding_capex_solar_power,
                "currency_code": tss.currency_code,
                "approved_by": str(tss.approved_by) if tss.approved_by else None,
                "approved_at": tss.approved_at.isoformat() if tss.approved_at else None,
            }
            if tss is not None
            else None
        ),
        "lease": (
            {
                "id": str(lease.id),
                "contract_type": lease.contract_type.value,
                "status": lease.status.value,
                "ardhisasa_title_verified": lease.ardhisasa_title_verified,
                "title_search_date": lease.title_search_date.isoformat()
                if lease.title_search_date
                else None,
                "monthly_base_rent": lease.monthly_base_rent,
                "revenue_share_pct": lease.revenue_share_pct,
                "security_deposit": lease.security_deposit,
                "currency_code": lease.currency_code,
                "term_months": lease.term_months,
                "rent_free_grace_months": lease.rent_free_grace_months,
                "escalation_pct": lease.escalation_pct,
                "escalation_interval_months": lease.escalation_interval_months,
                "has_permit_escape_clause": lease.has_permit_escape_clause,
                "permits_subletting_ecosystem": lease.permits_subletting_ecosystem,
                "has_equipment_removal_right": lease.has_equipment_removal_right,
                "signed_date": lease.signed_date.isoformat() if lease.signed_date else None,
                "commencement_date": lease.commencement_date.isoformat()
                if lease.commencement_date
                else None,
                "expiry_date": lease.expiry_date.isoformat() if lease.expiry_date else None,
                "document_media_id": str(lease.document_media_id)
                if lease.document_media_id
                else None,
            }
            if lease is not None
            else None
        ),
        "permits": [
            {
                "id": str(p.id),
                "category": p.category.value,
                "authority_name": p.authority_name,
                "reference_number": p.reference_number,
                "status": p.status.value,
                "is_mandatory_for_ntp": p.is_mandatory_for_ntp,
                "quoted_fee_amount": p.quoted_fee_amount,
                "currency_code": p.currency_code,
                "submitted_at": p.submitted_at.isoformat() if p.submitted_at else None,
                "due_or_expiry_date": p.due_or_expiry_date.isoformat()
                if p.due_or_expiry_date
                else None,
                "approved_at": p.approved_at.isoformat() if p.approved_at else None,
                "blocker_notes": p.blocker_notes,
                "certificate_media_id": str(p.certificate_media_id)
                if p.certificate_media_id
                else None,
            }
            for p in readiness.permits
        ],
        "documents": [
            {
                "id": str(m.id),
                "media_tag": m.media_tag.value,
                "filename": media_filename_from_key(m.storage_key),
                "mime_type": m.mime_type,
                "download_url": f"/api/v1/media/{m.id}",
                "captured_at": m.captured_at.isoformat() if m.captured_at else None,
                "created_at": m.created_at.isoformat() if m.created_at else None,
            }
            for m in media_rows
        ],
        "siblings_moved_to_reserve": siblings_moved,
    }

    safe_payload = to_json_safe(core_payload)
    canonical = json.dumps(safe_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    safe_payload["integrity_sha256"] = hashlib.sha256(canonical).hexdigest()
    return safe_payload
