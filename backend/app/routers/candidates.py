from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    ALL_AUTHENTICATED,
    PIPELINE_WRITERS,
    SCOUT_SUBMITTERS,
    require_roles,
)
from app.config import get_settings
from app.db import AppMode, get_app_mode, get_db
from app.models.enums import (
    CandidateStage,
    DecisionTier,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    RubricCategoryCode,
    UserRole,
)
from app.models.site_planner import (
    CandidateScore,
    KnockoutCheck,
    Organization,
    RubricCriterion,
    RubricVersion,
    SearchRing,
    SiteCandidate,
    User,
)
from app.schemas.domain import (
    CandidateKnockoutsResponse,
    CandidateRejectRequest,
    CandidateReopenRequest,
    CandidateScoreBatchRequest,
    CandidateScoreOut,
    CandidateScoresResponse,
    CandidateTransitionRequest,
    CandidateTransitionResponse,
    CostDeltaBreakdownOut,
    GraveyardProximityHitOut,
    KnockoutBatchUpdateRequest,
    KnockoutCheckItemIn,
    KnockoutCheckOut,
    KnockoutSingleUpdateRequest,
    SiteCandidateCreate,
    SiteCandidateResponse,
    SiteCandidateUpdate,
)
from app.services.audit import record_audit_log
from app.services.enrichment import enrich_candidate, run_background_enrichment
from app.services.rate_limit import rate_limit_user
from app.services.scoring import (
    CostDeltaBreakdown,
    compute_weighted_points,
    get_active_rubric,
    recalculate_candidate_cost_delta,
    recalculate_candidate_scores,
)
from app.services.security import (
    apply_scout_candidate_filter,
    assert_candidate_access,
    assert_candidate_mutable,
    mask_candidate_for_viewer,
)
from app.services.spatial import (
    GraveyardProximityHit,
    check_graveyard_proximity,
    extract_lng_lat,
    to_geojson_geometry,
    wkt_point,
    wkt_polygon_from_geojson,
)
from app.services.stage_gate import (
    ALL_KNOCKOUT_RULES,
    compute_knockout_status,
    evaluate_stage_transition,
)

router = APIRouter(prefix="/api/v1/candidates", tags=["candidates"])

SCORING_AND_KNOCKOUT_WRITERS = (
    UserRole.ADMIN,
    UserRole.ACQUISITION_MGR,
    UserRole.ENGINEER,
    UserRole.LEGAL,
)

_CATEGORY_ORDER = {
    RubricCategoryCode.DEMAND_ACCESS: 1,
    RubricCategoryCode.SOLAR_FOOTPRINT: 2,
    RubricCategoryCode.GRID_UTILITY: 3,
    RubricCategoryCode.COMMERCIAL_LEGAL: 4,
    RubricCategoryCode.ECOSYSTEM_PARTNER: 5,
}


def _to_graveyard_out(hits: list[GraveyardProximityHit]) -> list[GraveyardProximityHitOut]:
    return [
        GraveyardProximityHitOut(
            candidate_id=h.candidate_id,
            candidate_code=h.candidate_code,
            name=h.name,
            distance_m=h.distance_m,
            graveyard_reason_codes=h.graveyard_reason_codes,
            graveyard_notes=h.graveyard_notes,
            rejected_at=h.rejected_at,
        )
        for h in hits
    ]


def _hits_to_enrichment_dicts(hits: list[GraveyardProximityHit]) -> list[dict[str, Any]]:
    return [
        {
            "candidate_id": str(h.candidate_id),
            "candidate_code": h.candidate_code,
            "name": h.name,
            "distance_m": h.distance_m,
            "graveyard_reason_codes": h.graveyard_reason_codes,
            "graveyard_notes": h.graveyard_notes,
            "rejected_at": h.rejected_at.isoformat() if h.rejected_at else None,
        }
        for h in hits
    ]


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


def _extract_rejection_history(candidate: SiteCandidate) -> list[dict[str, Any]]:
    enrichment = candidate.auto_enrichment_json or {}
    history = enrichment.get("rejection_history")
    if isinstance(history, list):
        return list(history)
    return []


def _serialize_candidate(
    candidate: SiteCandidate,
    *,
    graveyard_warnings: list[GraveyardProximityHit] | None = None,
    cost_delta: CostDeltaBreakdown | None = None,
) -> SiteCandidateResponse:
    lng, lat = extract_lng_lat(candidate.location_point)
    assert lng is not None and lat is not None
    return SiteCandidateResponse(
        id=candidate.id,
        candidate_code=candidate.candidate_code,
        search_ring_id=candidate.search_ring_id,
        name=candidate.name,
        lat=lat,
        lng=lng,
        parcel_polygon=to_geojson_geometry(candidate.parcel_polygon),
        address_description=candidate.address_description,
        parcel_lr_number=candidate.parcel_lr_number,
        landlord_org_id=candidate.landlord_org_id,
        is_host_site_partner=candidate.is_host_site_partner,
        usable_area_sqm=candidate.usable_area_sqm,
        stage=candidate.stage,
        knockout_status=candidate.knockout_status,
        graveyard_reason_codes=candidate.graveyard_reason_codes,
        graveyard_notes=candidate.graveyard_notes,
        rejected_at=candidate.rejected_at,
        rejection_history=_extract_rejection_history(candidate),
        rubric_version_id=candidate.rubric_version_id,
        provisional_score=candidate.provisional_score,
        score_completeness_pct=candidate.score_completeness_pct,
        final_score=candidate.final_score,
        decision_tier=candidate.decision_tier,
        asking_rent_monthly=candidate.asking_rent_monthly,
        currency_code=candidate.currency_code,
        est_civil_capex_delta=candidate.est_civil_capex_delta,
        est_grid_tiein_capex=candidate.est_grid_tiein_capex,
        est_solar_bess_delta=candidate.est_solar_bess_delta,
        cost_delta_3yr_local=candidate.cost_delta_3yr_local,
        cost_delta_3yr_usd=candidate.cost_delta_3yr_usd,
        fx_rate_to_usd=candidate.fx_rate_to_usd,
        auto_enrichment_json=candidate.auto_enrichment_json,
        inventory_site_id=candidate.inventory_site_id,
        scouted_by=candidate.scouted_by,
        created_at=candidate.created_at,
        updated_at=candidate.updated_at,
        graveyard_warnings=_to_graveyard_out(graveyard_warnings or []),
        cost_delta_breakdown=_to_cost_delta_out(cost_delta),
    )


def _candidate_snapshot(candidate: SiteCandidate) -> dict[str, Any]:
    lng, lat = extract_lng_lat(candidate.location_point)
    return {
        "candidate_code": candidate.candidate_code,
        "search_ring_id": str(candidate.search_ring_id),
        "name": candidate.name,
        "lat": lat,
        "lng": lng,
        "stage": candidate.stage.value,
        "knockout_status": candidate.knockout_status.value,
        "provisional_score": float(candidate.provisional_score)
        if candidate.provisional_score is not None
        else None,
        "score_completeness_pct": float(candidate.score_completeness_pct)
        if candidate.score_completeness_pct is not None
        else None,
        "final_score": float(candidate.final_score) if candidate.final_score is not None else None,
        "decision_tier": candidate.decision_tier.value,
        "asking_rent_monthly": float(candidate.asking_rent_monthly)
        if candidate.asking_rent_monthly is not None
        else None,
        "cost_delta_3yr_local": float(candidate.cost_delta_3yr_local)
        if candidate.cost_delta_3yr_local is not None
        else None,
        "cost_delta_3yr_usd": float(candidate.cost_delta_3yr_usd)
        if candidate.cost_delta_3yr_usd is not None
        else None,
        "graveyard_reason_codes": candidate.graveyard_reason_codes,
        "graveyard_notes": candidate.graveyard_notes,
        "inventory_site_id": candidate.inventory_site_id,
    }


async def _get_candidate_or_404(db: AsyncSession, candidate_id: uuid.UUID) -> SiteCandidate:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    return candidate


async def _ensure_all_knockout_rows(
    db: AsyncSession, candidate_id: uuid.UUID
) -> list[KnockoutCheck]:
    existing = (
        await db.execute(
            select(KnockoutCheck).where(KnockoutCheck.candidate_id == candidate_id)
        )
    ).scalars().all()
    by_rule = {c.rule_code: c for c in existing}

    created = False
    for rule in ALL_KNOCKOUT_RULES:
        if rule not in by_rule:
            row = KnockoutCheck(
                candidate_id=candidate_id,
                rule_code=rule,
                result=KnockoutCheckResult.PENDING,
            )
            db.add(row)
            by_rule[rule] = row
            created = True
    if created:
        await db.flush()

    return [by_rule[rule] for rule in ALL_KNOCKOUT_RULES]


# ---------------------------------------------------------------------------
# Candidate CRUD + Automatic 50m Graveyard Check + Cost Delta
# ---------------------------------------------------------------------------


@router.get("", response_model=list[SiteCandidateResponse])
async def list_candidates(
    search_ring_id: uuid.UUID | None = Query(default=None),
    stage: CandidateStage | None = Query(default=None),
    decision_tier: DecisionTier | None = Query(default=None),
    knockout_status: KnockoutStatus | None = Query(default=None),
    landlord_org_id: uuid.UUID | None = Query(default=None),
    include_graveyard: bool = Query(default=True),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[SiteCandidateResponse]:
    stmt = apply_scout_candidate_filter(
        select(SiteCandidate).order_by(SiteCandidate.created_at.desc()),
        current_user,
    )
    if search_ring_id is not None:
        stmt = stmt.where(SiteCandidate.search_ring_id == search_ring_id)
    if stage is not None:
        stmt = stmt.where(SiteCandidate.stage == stage)
    elif not include_graveyard:
        stmt = stmt.where(SiteCandidate.stage != CandidateStage.REJECTED_GRAVEYARD)
    if decision_tier is not None:
        stmt = stmt.where(SiteCandidate.decision_tier == decision_tier)
    if knockout_status is not None:
        stmt = stmt.where(SiteCandidate.knockout_status == knockout_status)
    if landlord_org_id is not None:
        stmt = stmt.where(SiteCandidate.landlord_org_id == landlord_org_id)

    rows = (await db.execute(stmt)).scalars().all()
    return [mask_candidate_for_viewer(_serialize_candidate(row), current_user) for row in rows]


@router.get("/{candidate_id}", response_model=SiteCandidateResponse)
async def get_candidate(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> SiteCandidateResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    lng, lat = extract_lng_lat(candidate.location_point)
    assert lng is not None and lat is not None
    settings = get_settings()
    hits = await check_graveyard_proximity(
        db,
        lng=lng,
        lat=lat,
        radius_meters=settings.graveyard_proximity_meters,
        exclude_candidate_id=candidate.id,
    )
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=False)
    return mask_candidate_for_viewer(
        _serialize_candidate(
            candidate, graveyard_warnings=hits, cost_delta=breakdown
        ),
        current_user,
    )


@router.post("", response_model=SiteCandidateResponse, status_code=status.HTTP_201_CREATED)
async def create_candidate(
    body: SiteCandidateCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles(*SCOUT_SUBMITTERS)),
    db: AsyncSession = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
) -> SiteCandidateResponse:
    ring = await db.get(SearchRing, body.search_ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")

    dup = await db.scalar(
        select(SiteCandidate.id).where(SiteCandidate.candidate_code == body.candidate_code.strip())
    )
    if dup is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Candidate with candidate_code '{body.candidate_code}' already exists",
        )

    if body.landlord_org_id is not None:
        org = await db.get(Organization, body.landlord_org_id)
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Landlord organization not found"
            )

    parcel_wkt: str | None = None
    if body.parcel_polygon is not None:
        try:
            parcel_wkt = wkt_polygon_from_geojson(body.parcel_polygon)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
            ) from exc

    active_rubric = await get_active_rubric(db)
    settings = get_settings()
    graveyard_hits = await check_graveyard_proximity(
        db,
        lng=body.lng,
        lat=body.lat,
        radius_meters=settings.graveyard_proximity_meters,
    )

    candidate = SiteCandidate(
        candidate_code=body.candidate_code.strip(),
        search_ring_id=body.search_ring_id,
        name=body.name.strip(),
        location_point=wkt_point(body.lng, body.lat),
        parcel_polygon=parcel_wkt,
        address_description=body.address_description,
        parcel_lr_number=body.parcel_lr_number,
        landlord_org_id=body.landlord_org_id,
        is_host_site_partner=body.is_host_site_partner,
        usable_area_sqm=body.usable_area_sqm,
        stage=CandidateStage.DRAFT_INTAKE,
        knockout_status=KnockoutStatus.PENDING,
        rubric_version_id=active_rubric.id if active_rubric else None,
        score_completeness_pct=Decimal("0.00"),
        decision_tier=DecisionTier.UNSCORED,
        asking_rent_monthly=body.asking_rent_monthly,
        currency_code=body.currency_code.upper(),
        est_civil_capex_delta=body.est_civil_capex_delta,
        est_grid_tiein_capex=body.est_grid_tiein_capex,
        est_solar_bess_delta=body.est_solar_bess_delta,
        fx_rate_to_usd=body.fx_rate_to_usd,
        auto_enrichment_json={"graveyard_hits_50m": _hits_to_enrichment_dicts(graveyard_hits)},
        scouted_by=current_user.id,
    )
    db.add(candidate)
    await db.flush()

    await _ensure_all_knockout_rows(db, candidate.id)
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await db.refresh(candidate)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="CANDIDATE_CREATED",
        actor_user_id=current_user.id,
        after={
            **_candidate_snapshot(candidate),
            "graveyard_warning_count": len(graveyard_hits),
        },
    )
    await db.commit()
    await db.refresh(candidate)

    background_tasks.add_task(run_background_enrichment, candidate.id, mode)

    return _serialize_candidate(
        candidate, graveyard_warnings=graveyard_hits, cost_delta=breakdown
    )


@router.patch("/{candidate_id}", response_model=SiteCandidateResponse)
async def update_candidate(
    candidate_id: uuid.UUID,
    body: SiteCandidateUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
) -> SiteCandidateResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update")
    before = _candidate_snapshot(candidate)
    updates = body.model_dump(exclude_unset=True)

    if "landlord_org_id" in updates and updates["landlord_org_id"] is not None:
        org = await db.get(Organization, updates["landlord_org_id"])
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Landlord organization not found"
            )

    pin_moved = "lat" in updates or "lng" in updates
    if pin_moved:
        lat = updates.pop("lat")
        lng = updates.pop("lng")
        candidate.location_point = wkt_point(lng, lat)

    if "parcel_polygon" in updates:
        poly = updates.pop("parcel_polygon")
        if poly is None:
            candidate.parcel_polygon = None
        else:
            try:
                candidate.parcel_polygon = wkt_polygon_from_geojson(poly)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
                ) from exc

    if "currency_code" in updates and updates["currency_code"] is not None:
        updates["currency_code"] = updates["currency_code"].upper()

    for field, value in updates.items():
        setattr(candidate, field, value)

    await db.flush()
    await db.refresh(candidate)

    cur_lng, cur_lat = extract_lng_lat(candidate.location_point)
    assert cur_lng is not None and cur_lat is not None
    settings = get_settings()
    graveyard_hits = await check_graveyard_proximity(
        db,
        lng=cur_lng,
        lat=cur_lat,
        radius_meters=settings.graveyard_proximity_meters,
        exclude_candidate_id=candidate.id,
    )
    if pin_moved:
        enrichment = dict(candidate.auto_enrichment_json or {})
        enrichment["graveyard_hits_50m"] = _hits_to_enrichment_dicts(graveyard_hits)
        candidate.auto_enrichment_json = enrichment

    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await db.flush()
    await db.refresh(candidate)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="CANDIDATE_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after={
            **_candidate_snapshot(candidate),
            "pin_moved": pin_moved,
            "graveyard_warning_count": len(graveyard_hits),
        },
    )
    await db.commit()
    await db.refresh(candidate)

    if pin_moved:
        background_tasks.add_task(run_background_enrichment, candidate.id, mode)

    return _serialize_candidate(
        candidate, graveyard_warnings=graveyard_hits, cost_delta=breakdown
    )


@router.post(
    "/{candidate_id}/enrich",
    response_model=SiteCandidateResponse,
    dependencies=[
        Depends(
            rate_limit_user(
                bucket="gis_enrichment",
                limit_setting="enrich_rate_limit_requests",
            )
        )
    ],
)
async def trigger_candidate_enrichment(
    candidate_id: uuid.UUID,
    current_user: User = Depends(
        require_roles(
            UserRole.ADMIN,
            UserRole.ACQUISITION_MGR,
            UserRole.ENGINEER,
            UserRole.FIELD_SCOUT,
        )
    ),
    db: AsyncSession = Depends(get_db),
) -> SiteCandidateResponse:
    """Re-run PVGIS solar irradiance, OSM Overpass 500 m POIs, and PostGIS spatial enrichment."""
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    await enrich_candidate(db, candidate, actor_user_id=current_user.id, commit=True)

    lng, lat = extract_lng_lat(candidate.location_point)
    assert lng is not None and lat is not None
    settings = get_settings()
    hits = await check_graveyard_proximity(
        db,
        lng=lng,
        lat=lat,
        radius_meters=settings.graveyard_proximity_meters,
        exclude_candidate_id=candidate.id,
    )
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=False)
    return _serialize_candidate(
        candidate, graveyard_warnings=hits, cost_delta=breakdown
    )


# ---------------------------------------------------------------------------
# Stage 0 Hard Knockouts
# ---------------------------------------------------------------------------


def _serialize_knockouts(
    candidate: SiteCandidate, checks: list[KnockoutCheck]
) -> CandidateKnockoutsResponse:
    by_rule = {c.rule_code: c for c in checks}
    ordered = []
    for rule in ALL_KNOCKOUT_RULES:
        row = by_rule.get(rule)
        ordered.append(
            KnockoutCheckOut(
                id=row.id if row else None,
                candidate_id=candidate.id,
                rule_code=rule,
                result=row.result if row else KnockoutCheckResult.PENDING,
                evidence_note=row.evidence_note if row else None,
                checked_by=row.checked_by if row else None,
                checked_at=row.checked_at if row else None,
            )
        )
    return CandidateKnockoutsResponse(
        candidate_id=candidate.id,
        knockout_status=candidate.knockout_status,
        checks=ordered,
    )


async def _apply_knockout_updates(
    db: AsyncSession,
    candidate: SiteCandidate,
    items: list[KnockoutCheckItemIn],
    current_user: User,
) -> CandidateKnockoutsResponse:
    # Enforce ADMIN-only WAIVED_BY_ADMIN
    for item in items:
        if item.result == KnockoutCheckResult.WAIVED_BY_ADMIN and current_user.role != UserRole.ADMIN:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only ADMIN users may apply WAIVED_BY_ADMIN to a hard knockout rule",
            )

    existing_rows = await _ensure_all_knockout_rows(db, candidate.id)
    by_rule = {c.rule_code: c for c in existing_rows}

    before_state = {
        "knockout_status": candidate.knockout_status.value,
        "checks": {
            r.value: {
                "result": by_rule[r].result.value,
                "evidence_note": by_rule[r].evidence_note,
            }
            for r in ALL_KNOCKOUT_RULES
        },
    }

    now = datetime.now(UTC)
    any_waived = False
    for item in items:
        row = by_rule[item.rule_code]
        row.result = item.result
        row.evidence_note = item.evidence_note.strip() if item.evidence_note else None
        row.checked_by = current_user.id
        row.checked_at = now
        if item.result == KnockoutCheckResult.WAIVED_BY_ADMIN:
            any_waived = True

    all_rows = [by_rule[r] for r in ALL_KNOCKOUT_RULES]
    candidate.knockout_status = compute_knockout_status(all_rows)
    await db.flush()

    after_state = {
        "knockout_status": candidate.knockout_status.value,
        "checks": {
            r.value: {
                "result": by_rule[r].result.value,
                "evidence_note": by_rule[r].evidence_note,
            }
            for r in ALL_KNOCKOUT_RULES
        },
    }
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="KNOCKOUT_WAIVED_BY_ADMIN" if any_waived else "KNOCKOUT_UPDATED",
        actor_user_id=current_user.id,
        before=before_state,
        after=after_state,
    )
    await db.commit()
    await db.refresh(candidate)
    return _serialize_knockouts(candidate, all_rows)


@router.get("/{candidate_id}/knockouts", response_model=CandidateKnockoutsResponse)
async def get_candidate_knockouts(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> CandidateKnockoutsResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    rows = (
        await db.execute(
            select(KnockoutCheck).where(KnockoutCheck.candidate_id == candidate.id)
        )
    ).scalars().all()
    return _serialize_knockouts(candidate, list(rows))


@router.put("/{candidate_id}/knockouts", response_model=CandidateKnockoutsResponse)
async def upsert_candidate_knockouts(
    candidate_id: uuid.UUID,
    body: KnockoutBatchUpdateRequest,
    current_user: User = Depends(require_roles(*SCORING_AND_KNOCKOUT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> CandidateKnockoutsResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update knockouts on")
    return await _apply_knockout_updates(db, candidate, body.checks, current_user)


@router.put(
    "/{candidate_id}/knockouts/{rule_code}", response_model=CandidateKnockoutsResponse
)
async def upsert_single_knockout(
    candidate_id: uuid.UUID,
    rule_code: KnockoutRuleCode,
    body: KnockoutSingleUpdateRequest,
    current_user: User = Depends(require_roles(*SCORING_AND_KNOCKOUT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> CandidateKnockoutsResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update knockouts on")
    item = KnockoutCheckItemIn(
        rule_code=rule_code,
        result=body.result,
        evidence_note=body.evidence_note,
    )
    return await _apply_knockout_updates(db, candidate, [item], current_user)


# ---------------------------------------------------------------------------
# Graveyard Reject & Reopen
# ---------------------------------------------------------------------------


@router.post("/{candidate_id}/reject", response_model=SiteCandidateResponse)
async def reject_candidate(
    candidate_id: uuid.UUID,
    body: CandidateRejectRequest,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SiteCandidateResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    if candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot reject a candidate that has already graduated to operational inventory",
        )

    before = _candidate_snapshot(candidate)
    now = datetime.now(UTC)
    previous_stage = candidate.stage

    enrichment = dict(candidate.auto_enrichment_json or {})
    history = list(enrichment.get("rejection_history") or [])
    history.append(
        {
            "rejected_at": now.isoformat(),
            "rejected_by": str(current_user.id),
            "previous_stage": previous_stage.value,
            "search_ring_id": str(candidate.search_ring_id),
            "reason_codes": body.graveyard_reason_codes,
            "notes": body.graveyard_notes.strip(),
        }
    )
    enrichment["rejection_history"] = history

    candidate.stage = CandidateStage.REJECTED_GRAVEYARD
    candidate.graveyard_reason_codes = body.graveyard_reason_codes
    candidate.graveyard_notes = body.graveyard_notes.strip()
    candidate.rejected_at = now
    candidate.auto_enrichment_json = enrichment
    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="CANDIDATE_REJECTED",
        actor_user_id=current_user.id,
        before=before,
        after=_candidate_snapshot(candidate),
    )
    await db.commit()
    await db.refresh(candidate)
    return _serialize_candidate(candidate)


@router.post("/{candidate_id}/reopen", response_model=SiteCandidateResponse)
async def reopen_candidate(
    candidate_id: uuid.UUID,
    body: CandidateReopenRequest,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SiteCandidateResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    if candidate.stage != CandidateStage.REJECTED_GRAVEYARD:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Only candidates in REJECTED_GRAVEYARD can be reopened "
                f"(currently {candidate.stage.value})"
            ),
        )

    if body.target_search_ring_id is not None:
        ring = await db.get(SearchRing, body.target_search_ring_id)
        if ring is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Target search ring not found"
            )

    before = _candidate_snapshot(candidate)
    now = datetime.now(UTC)

    enrichment = dict(candidate.auto_enrichment_json or {})
    history = list(enrichment.get("rejection_history") or [])

    # Preserve pre-existing rejection (e.g., seeded graveyard lot) if not already in history
    current_rejected_iso = candidate.rejected_at.isoformat() if candidate.rejected_at else None
    already_recorded = any(
        entry.get("rejected_at") == current_rejected_iso
        and entry.get("reason_codes") == (candidate.graveyard_reason_codes or [])
        for entry in history
    )
    if not already_recorded and (candidate.graveyard_reason_codes or candidate.graveyard_notes):
        history.append(
            {
                "rejected_at": current_rejected_iso,
                "search_ring_id": str(candidate.search_ring_id),
                "reason_codes": list(candidate.graveyard_reason_codes or []),
                "notes": candidate.graveyard_notes,
            }
        )

    if history:
        latest = dict(history[-1])
        latest["reopened_at"] = now.isoformat()
        latest["reopened_by"] = str(current_user.id)
        latest["reopen_notes"] = body.reopen_notes.strip()
        if body.target_search_ring_id is not None:
            latest["reopened_into_ring_id"] = str(body.target_search_ring_id)
        history[-1] = latest

    enrichment["rejection_history"] = history
    candidate.auto_enrichment_json = enrichment
    candidate.stage = body.target_stage
    if body.target_search_ring_id is not None:
        candidate.search_ring_id = body.target_search_ring_id

    await db.flush()
    await _ensure_all_knockout_rows(db, candidate.id)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="CANDIDATE_REOPENED",
        actor_user_id=current_user.id,
        before=before,
        after={
            **_candidate_snapshot(candidate),
            "reopen_notes": body.reopen_notes.strip(),
            "rejection_history_count": len(history),
        },
    )
    await db.commit()
    await db.refresh(candidate)
    return _serialize_candidate(candidate)


# ---------------------------------------------------------------------------
# Versioned 100-Point Scoring
# ---------------------------------------------------------------------------


async def _build_scores_response(
    db: AsyncSession, candidate: SiteCandidate
) -> CandidateScoresResponse:
    rubric: RubricVersion | None = None
    if candidate.rubric_version_id is not None:
        rubric = await db.get(RubricVersion, candidate.rubric_version_id)
    if rubric is None:
        rubric = await get_active_rubric(db)
    if rubric is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No active rubric version configured",
        )

    criteria = (
        await db.execute(
            select(RubricCriterion).where(RubricCriterion.rubric_version_id == rubric.id)
        )
    ).scalars().all()
    crit_by_id = {c.id: c for c in criteria}

    score_rows = (
        await db.execute(
            select(CandidateScore).where(CandidateScore.candidate_id == candidate.id)
        )
    ).scalars().all()

    score_outs: list[CandidateScoreOut] = []
    for row in score_rows:
        crit = crit_by_id.get(row.criterion_id)
        if crit is None:
            continue
        score_outs.append(
            CandidateScoreOut(
                id=row.id,
                candidate_id=row.candidate_id,
                criterion_id=row.criterion_id,
                criterion_code=crit.criterion_code,
                category_code=crit.category_code,
                display_name=crit.display_name,
                weight_points=crit.weight_points,
                score_1_to_5=int(row.score_1_to_5),
                weighted_points=row.weighted_points,
                source_stage=row.source_stage,
                rationale=row.rationale,
                scored_by=row.scored_by,
                scored_at=row.scored_at,
            )
        )
    score_outs.sort(
        key=lambda s: (
            _CATEGORY_ORDER.get(s.category_code, 99),
            -s.weight_points,
            s.criterion_code,
        )
    )

    return CandidateScoresResponse(
        candidate_id=candidate.id,
        rubric_version_id=rubric.id,
        rubric_version_label=rubric.version_label,
        green_threshold=rubric.green_threshold,
        amber_threshold=rubric.amber_threshold,
        scored_criteria_count=len(score_outs),
        total_criteria_count=len(criteria),
        provisional_score=candidate.provisional_score,
        score_completeness_pct=candidate.score_completeness_pct or Decimal("0.00"),
        final_score=candidate.final_score,
        decision_tier=candidate.decision_tier,
        scores=score_outs,
    )


@router.get("/{candidate_id}/scores", response_model=CandidateScoresResponse)
async def get_candidate_scores(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> CandidateScoresResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    return await _build_scores_response(db, candidate)


@router.put("/{candidate_id}/scores", response_model=CandidateScoresResponse)
async def upsert_candidate_scores(
    candidate_id: uuid.UUID,
    body: CandidateScoreBatchRequest,
    current_user: User = Depends(require_roles(*SCORING_AND_KNOCKOUT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> CandidateScoresResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update rubric scores on")

    rubric: RubricVersion | None = None
    if candidate.rubric_version_id is not None:
        rubric = await db.get(RubricVersion, candidate.rubric_version_id)
    if rubric is None:
        rubric = await get_active_rubric(db)
    if rubric is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No active rubric version configured",
        )
    candidate.rubric_version_id = rubric.id

    criteria = (
        await db.execute(
            select(RubricCriterion).where(RubricCriterion.rubric_version_id == rubric.id)
        )
    ).scalars().all()
    by_id = {c.id: c for c in criteria}
    by_code = {c.criterion_code: c for c in criteria}

    existing_scores = (
        await db.execute(
            select(CandidateScore).where(CandidateScore.candidate_id == candidate.id)
        )
    ).scalars().all()
    existing_by_crit = {s.criterion_id: s for s in existing_scores}

    before_summary = {
        "provisional_score": float(candidate.provisional_score)
        if candidate.provisional_score is not None
        else None,
        "score_completeness_pct": float(candidate.score_completeness_pct or 0),
        "final_score": float(candidate.final_score) if candidate.final_score is not None else None,
        "decision_tier": candidate.decision_tier.value,
        "scores": {
            by_id[cid].criterion_code: int(sc.score_1_to_5)
            for cid, sc in existing_by_crit.items()
            if cid in by_id
        },
    }

    now = datetime.now(UTC)
    for item in body.scores:
        crit: RubricCriterion | None = None
        if item.criterion_id is not None:
            crit = by_id.get(item.criterion_id)
        elif item.criterion_code is not None:
            crit = by_code.get(item.criterion_code.strip().upper())

        if crit is None:
            ref = str(item.criterion_id or item.criterion_code)
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=(
                    f"Criterion '{ref}' does not belong to rubric version '{rubric.version_label}'"
                ),
            )

        weighted = compute_weighted_points(item.score_1_to_5, crit.weight_points)
        stage = item.source_stage or crit.collection_stage
        existing = existing_by_crit.get(crit.id)
        if existing is not None:
            existing.score_1_to_5 = item.score_1_to_5
            existing.weighted_points = weighted
            existing.source_stage = stage
            existing.rationale = item.rationale
            existing.scored_by = current_user.id
            existing.scored_at = now
        else:
            row = CandidateScore(
                candidate_id=candidate.id,
                criterion_id=crit.id,
                score_1_to_5=item.score_1_to_5,
                weighted_points=weighted,
                source_stage=stage,
                rationale=item.rationale,
                scored_by=current_user.id,
                scored_at=now,
            )
            db.add(row)
            existing_by_crit[crit.id] = row

    await db.flush()
    calc = await recalculate_candidate_scores(db, candidate)

    after_summary = {
        "provisional_score": float(calc.provisional_score)
        if calc.provisional_score is not None
        else None,
        "score_completeness_pct": float(calc.score_completeness_pct),
        "final_score": float(calc.final_score) if calc.final_score is not None else None,
        "decision_tier": calc.decision_tier.value,
        "scores": {
            by_id[cid].criterion_code: int(sc.score_1_to_5)
            for cid, sc in existing_by_crit.items()
            if cid in by_id
        },
    }
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="SCORES_UPDATED",
        actor_user_id=current_user.id,
        before=before_summary,
        after=after_summary,
    )
    await db.commit()
    await db.refresh(candidate)
    return await _build_scores_response(db, candidate)


# ---------------------------------------------------------------------------
# 3-Year Cost Delta
# ---------------------------------------------------------------------------


@router.get("/{candidate_id}/cost-delta", response_model=CostDeltaBreakdownOut)
async def get_candidate_cost_delta(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> CostDeltaBreakdownOut:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=False)
    out = _to_cost_delta_out(breakdown)
    assert out is not None
    return out


@router.post("/{candidate_id}/cost-delta/recalculate", response_model=CostDeltaBreakdownOut)
async def recalculate_cost_delta_endpoint(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> CostDeltaBreakdownOut:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="recalculate cost delta on")
    before = {
        "cost_delta_3yr_local": float(candidate.cost_delta_3yr_local)
        if candidate.cost_delta_3yr_local is not None
        else None,
        "cost_delta_3yr_usd": float(candidate.cost_delta_3yr_usd)
        if candidate.cost_delta_3yr_usd is not None
        else None,
    }
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="COST_DELTA_RECALCULATED",
        actor_user_id=current_user.id,
        before=before,
        after={
            "cost_delta_3yr_local": float(breakdown.cost_delta_3yr_local),
            "cost_delta_3yr_usd": float(breakdown.cost_delta_3yr_usd),
            "rent_source": breakdown.rent_source,
        },
    )
    await db.commit()
    out = _to_cost_delta_out(breakdown)
    assert out is not None
    return out


# ---------------------------------------------------------------------------
# Stage-Gate Transitions
# ---------------------------------------------------------------------------


@router.post("/{candidate_id}/transition", response_model=CandidateTransitionResponse)
async def transition_candidate_stage(
    candidate_id: uuid.UUID,
    body: CandidateTransitionRequest,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> CandidateTransitionResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    previous_stage = candidate.stage

    evaluation = await evaluate_stage_transition(
        db,
        candidate=candidate,
        target_stage=body.target_stage,
        actor=current_user,
        inventory_site_id=body.inventory_site_id,
    )
    if not evaluation.allowed:
        raise HTTPException(
            status_code=evaluation.status_code,
            detail={
                "message": (
                    f"Cannot transition candidate '{candidate.candidate_code}' from "
                    f"{previous_stage.value} to {body.target_stage.value}"
                ),
                "gate_failures": evaluation.reasons,
            },
        )

    before = {
        "stage": previous_stage.value,
        "knockout_status": candidate.knockout_status.value,
        "decision_tier": candidate.decision_tier.value,
        "inventory_site_id": candidate.inventory_site_id,
    }

    candidate.stage = body.target_stage
    if body.target_stage == CandidateStage.KNOCKOUT_REVIEW:
        await _ensure_all_knockout_rows(db, candidate.id)
    if body.target_stage == CandidateStage.GRADUATED_TO_INVENTORY and body.inventory_site_id:
        candidate.inventory_site_id = body.inventory_site_id.strip()

    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="STAGE_TRANSITION",
        actor_user_id=current_user.id,
        before=before,
        after={
            "stage": candidate.stage.value,
            "knockout_status": candidate.knockout_status.value,
            "decision_tier": candidate.decision_tier.value,
            "inventory_site_id": candidate.inventory_site_id,
            "notes": body.notes,
        },
    )
    await db.commit()
    await db.refresh(candidate)

    return CandidateTransitionResponse(
        candidate_id=candidate.id,
        candidate_code=candidate.candidate_code,
        previous_stage=previous_stage,
        current_stage=candidate.stage,
        knockout_status=candidate.knockout_status,
        decision_tier=candidate.decision_tier,
        inventory_site_id=candidate.inventory_site_id,
        candidate=_serialize_candidate(candidate),
    )
