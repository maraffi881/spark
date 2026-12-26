from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, ENGINEER_WRITERS, require_roles
from app.db import get_db
from app.models.enums import CandidateStage, TssStatus
from app.models.site_planner import SiteCandidate, TechnicalSiteSurvey, User
from app.schemas.domain import CostDeltaBreakdownOut
from app.schemas.phase4 import (
    TechnicalSiteSurveyResponse,
    TechnicalSiteSurveyUpdate,
    TechnicalSiteSurveyUpsert,
)
from app.services.audit import record_audit_log
from app.services.scoring import CostDeltaBreakdown, recalculate_candidate_cost_delta
from app.services.security import assert_candidate_access, assert_candidate_mutable

router = APIRouter(prefix="/api/v1/candidates/{candidate_id}/tss", tags=["tss"])


def _to_cost_delta_out(b: CostDeltaBreakdown | None) -> CostDeltaBreakdownOut | None:
    if b is None:
        return None
    return CostDeltaBreakdownOut(
        currency_code=b.currency_code,
        extra_civil_capex=b.extra_civil_capex,
        grid_tiein_capex=b.grid_tiein_capex,
        solar_bess_delta_capex=b.solar_bess_delta_capex,
        rent_36m_local=b.rent_36m_local,
        rent_source=b.rent_source,
        monthly_base_rent=b.monthly_base_rent,
        rent_free_grace_months=b.rent_free_grace_months,
        escalation_pct=b.escalation_pct,
        escalation_interval_months=b.escalation_interval_months,
        cost_delta_3yr_local=b.cost_delta_3yr_local,
        cost_delta_3yr_usd=b.cost_delta_3yr_usd,
        fx_rate_to_usd=b.fx_rate_to_usd,
    )


def _tss_snapshot(tss: TechnicalSiteSurvey) -> dict[str, Any]:
    return {
        "tss_status": tss.tss_status.value,
        "survey_date": tss.survey_date.isoformat() if tss.survey_date else None,
        "kplc_transformer_id": tss.kplc_transformer_id,
        "distance_to_3phase_m": tss.distance_to_3phase_m,
        "transformer_headroom_kva": float(tss.transformer_headroom_kva)
        if tss.transformer_headroom_kva is not None
        else None,
        "soil_type": tss.soil_type.value if tss.soil_type else None,
        "planned_charging_bays": tss.planned_charging_bays,
        "planned_solar_kwp": float(tss.planned_solar_kwp)
        if tss.planned_solar_kwp is not None
        else None,
        "planned_bess_kwh": float(tss.planned_bess_kwh)
        if tss.planned_bess_kwh is not None
        else None,
        "binding_capex_civil": float(tss.binding_capex_civil)
        if tss.binding_capex_civil is not None
        else None,
        "binding_capex_grid": float(tss.binding_capex_grid)
        if tss.binding_capex_grid is not None
        else None,
        "binding_capex_solar_power": float(tss.binding_capex_solar_power)
        if tss.binding_capex_solar_power is not None
        else None,
    }


def _serialize_tss(
    tss: TechnicalSiteSurvey, breakdown: CostDeltaBreakdown | None = None
) -> TechnicalSiteSurveyResponse:
    return TechnicalSiteSurveyResponse(
        id=tss.id,
        candidate_id=tss.candidate_id,
        engineer_id=tss.engineer_id,
        survey_date=tss.survey_date,
        kplc_transformer_id=tss.kplc_transformer_id,
        distance_to_3phase_m=tss.distance_to_3phase_m,
        transformer_headroom_kva=tss.transformer_headroom_kva,
        soil_type=tss.soil_type,
        drainage_plan=tss.drainage_plan,
        planned_charging_bays=tss.planned_charging_bays,
        planned_solar_kwp=tss.planned_solar_kwp,
        planned_bess_kwh=tss.planned_bess_kwh,
        ecosystem_stalls_json=tss.ecosystem_stalls_json,
        binding_capex_civil=tss.binding_capex_civil,
        binding_capex_grid=tss.binding_capex_grid,
        binding_capex_solar_power=tss.binding_capex_solar_power,
        currency_code=tss.currency_code,
        tss_status=tss.tss_status,
        approved_by=tss.approved_by,
        approved_at=tss.approved_at,
        cost_delta_breakdown=_to_cost_delta_out(breakdown),
    )


async def _get_candidate_or_404(db: AsyncSession, candidate_id: uuid.UUID) -> SiteCandidate:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    return candidate


async def _sync_binding_capex_to_candidate(
    db: AsyncSession,
    candidate: SiteCandidate,
    tss: TechnicalSiteSurvey,
    *,
    apply_solar_capex_to_delta: bool = False,
) -> CostDeltaBreakdown:
    """Sync binding TSS civil/grid CapEx into candidate estimates and refresh 3-Yr Cost Delta."""
    if tss.binding_capex_civil is not None:
        candidate.est_civil_capex_delta = tss.binding_capex_civil
    if tss.binding_capex_grid is not None:
        candidate.est_grid_tiein_capex = tss.binding_capex_grid
    if apply_solar_capex_to_delta and tss.binding_capex_solar_power is not None:
        candidate.est_solar_bess_delta = tss.binding_capex_solar_power
    await db.flush()
    return await recalculate_candidate_cost_delta(db, candidate, persist=True)


@router.get("", response_model=TechnicalSiteSurveyResponse | None)
async def get_candidate_tss(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> TechnicalSiteSurveyResponse | None:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    tss = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate_id)
    )
    if tss is None:
        return None
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=False)
    return _serialize_tss(tss, breakdown)


@router.post("", response_model=TechnicalSiteSurveyResponse, status_code=status.HTTP_201_CREATED)
async def create_candidate_tss(
    candidate_id: uuid.UUID,
    body: TechnicalSiteSurveyUpsert,
    current_user: User = Depends(require_roles(*ENGINEER_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> TechnicalSiteSurveyResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="create TSS on")
    existing = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate_id)
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="TSS already exists for this candidate. Use PUT or PATCH to update it.",
        )

    now = datetime.now(UTC)
    tss = TechnicalSiteSurvey(
        candidate_id=candidate_id,
        engineer_id=current_user.id,
        survey_date=body.survey_date,
        kplc_transformer_id=body.kplc_transformer_id,
        distance_to_3phase_m=body.distance_to_3phase_m,
        transformer_headroom_kva=body.transformer_headroom_kva,
        soil_type=body.soil_type,
        drainage_plan=body.drainage_plan,
        planned_charging_bays=body.planned_charging_bays,
        planned_solar_kwp=body.planned_solar_kwp,
        planned_bess_kwh=body.planned_bess_kwh,
        ecosystem_stalls_json=body.ecosystem_stalls_json,
        binding_capex_civil=body.binding_capex_civil,
        binding_capex_grid=body.binding_capex_grid,
        binding_capex_solar_power=body.binding_capex_solar_power,
        currency_code=body.currency_code.upper(),
        tss_status=body.tss_status,
        approved_by=current_user.id if body.tss_status == TssStatus.APPROVED else None,
        approved_at=now if body.tss_status == TssStatus.APPROVED else None,
    )
    db.add(tss)
    await db.flush()

    breakdown = await _sync_binding_capex_to_candidate(
        db,
        candidate,
        tss,
        apply_solar_capex_to_delta=body.apply_solar_capex_to_delta,
    )

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="TSS_APPROVED" if body.tss_status == TssStatus.APPROVED else "TSS_CREATED",
        actor_user_id=current_user.id,
        after={
            **_tss_snapshot(tss),
            "cost_delta_3yr_local": float(breakdown.cost_delta_3yr_local),
        },
    )
    await db.commit()
    await db.refresh(tss)
    return _serialize_tss(tss, breakdown)


@router.put("", response_model=TechnicalSiteSurveyResponse)
async def upsert_candidate_tss(
    candidate_id: uuid.UUID,
    body: TechnicalSiteSurveyUpsert,
    current_user: User = Depends(require_roles(*ENGINEER_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> TechnicalSiteSurveyResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="modify TSS on")
    tss = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate_id)
    )
    now = datetime.now(UTC)
    is_new = tss is None
    before = _tss_snapshot(tss) if tss is not None else None

    if tss is None:
        tss = TechnicalSiteSurvey(candidate_id=candidate_id, engineer_id=current_user.id)
        db.add(tss)

    was_approved = (not is_new) and tss.tss_status == TssStatus.APPROVED

    tss.engineer_id = tss.engineer_id or current_user.id
    tss.survey_date = body.survey_date
    tss.kplc_transformer_id = body.kplc_transformer_id
    tss.distance_to_3phase_m = body.distance_to_3phase_m
    tss.transformer_headroom_kva = body.transformer_headroom_kva
    tss.soil_type = body.soil_type
    tss.drainage_plan = body.drainage_plan
    tss.planned_charging_bays = body.planned_charging_bays
    tss.planned_solar_kwp = body.planned_solar_kwp
    tss.planned_bess_kwh = body.planned_bess_kwh
    tss.ecosystem_stalls_json = body.ecosystem_stalls_json
    tss.binding_capex_civil = body.binding_capex_civil
    tss.binding_capex_grid = body.binding_capex_grid
    tss.binding_capex_solar_power = body.binding_capex_solar_power
    tss.currency_code = body.currency_code.upper()
    tss.tss_status = body.tss_status

    if body.tss_status == TssStatus.APPROVED and not was_approved:
        tss.approved_by = current_user.id
        tss.approved_at = now
    elif body.tss_status != TssStatus.APPROVED:
        tss.approved_by = None
        tss.approved_at = None

    await db.flush()
    breakdown = await _sync_binding_capex_to_candidate(
        db,
        candidate,
        tss,
        apply_solar_capex_to_delta=body.apply_solar_capex_to_delta,
    )

    action = (
        "TSS_APPROVED"
        if body.tss_status == TssStatus.APPROVED and not was_approved
        else ("TSS_CREATED" if is_new else "TSS_UPDATED")
    )
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action=action,
        actor_user_id=current_user.id,
        before=before,
        after={
            **_tss_snapshot(tss),
            "cost_delta_3yr_local": float(breakdown.cost_delta_3yr_local),
        },
    )
    await db.commit()
    await db.refresh(tss)
    return _serialize_tss(tss, breakdown)


@router.patch("", response_model=TechnicalSiteSurveyResponse)
async def patch_candidate_tss(
    candidate_id: uuid.UUID,
    body: TechnicalSiteSurveyUpdate,
    current_user: User = Depends(require_roles(*ENGINEER_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> TechnicalSiteSurveyResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="modify TSS on")
    tss = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate_id)
    )
    if tss is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="TSS not found for this candidate. Use POST or PUT to create it.",
        )

    before = _tss_snapshot(tss)
    was_approved = tss.tss_status == TssStatus.APPROVED
    updates = body.model_dump(exclude_unset=True)
    apply_solar = bool(updates.pop("apply_solar_capex_to_delta", False))

    if "currency_code" in updates and updates["currency_code"] is not None:
        updates["currency_code"] = updates["currency_code"].upper()

    for field, value in updates.items():
        setattr(tss, field, value)

    if tss.tss_status == TssStatus.APPROVED and not was_approved:
        tss.approved_by = current_user.id
        tss.approved_at = datetime.now(UTC)
    elif tss.tss_status != TssStatus.APPROVED:
        tss.approved_by = None
        tss.approved_at = None

    await db.flush()
    breakdown = await _sync_binding_capex_to_candidate(
        db, candidate, tss, apply_solar_capex_to_delta=apply_solar
    )

    action = "TSS_APPROVED" if tss.tss_status == TssStatus.APPROVED and not was_approved else "TSS_UPDATED"
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action=action,
        actor_user_id=current_user.id,
        before=before,
        after={
            **_tss_snapshot(tss),
            "cost_delta_3yr_local": float(breakdown.cost_delta_3yr_local),
        },
    )
    await db.commit()
    await db.refresh(tss)
    return _serialize_tss(tss, breakdown)


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
async def delete_candidate_tss(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ENGINEER_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    candidate = await _get_candidate_or_404(db, candidate_id)
    if candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete TSS from a candidate graduated to operational inventory",
        )
    tss = await db.scalar(
        select(TechnicalSiteSurvey).where(TechnicalSiteSurvey.candidate_id == candidate_id)
    )
    if tss is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="TSS not found")

    before = _tss_snapshot(tss)
    await db.delete(tss)
    await db.flush()
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="TSS_DELETED",
        actor_user_id=current_user.id,
        before=before,
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
