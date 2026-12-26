from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ADMIN_ONLY, ALL_AUTHENTICATED, PIPELINE_WRITERS, require_roles
from app.db import get_db
from app.models.enums import AuditActorType, DemandLeadStatus, SearchRingStatus, UserRole
from app.models.site_planner import DemandLead, SearchRing, SearchRingLead, SiteCandidate, User
from app.schemas.domain import (
    ApprovedRingConflictOut,
    CannibalizationCheckOut,
    OperationalSiteConflictOut,
    SearchRingCreate,
    SearchRingLeadsLinkRequest,
    SearchRingResponse,
    SearchRingUpdate,
)
from app.schemas.phase6 import ComparisonMemoRequest, ComparisonMemoResponse
from app.services.audit import record_audit_log
from app.services.comparison_memo import generate_executive_comparison_memo
from app.services.rate_limit import rate_limit_user
from app.services.security import NON_SCOUT_READERS, escape_like_pattern
from app.services.spatial import (
    CannibalizationCheckResult,
    check_ring_cannibalization,
    extract_lng_lat,
    to_geojson_geometry,
    wkt_point,
    wkt_polygon_from_geojson,
)

router = APIRouter(prefix="/api/v1/search-rings", tags=["search-rings"])


def _to_cannibalization_out(res: CannibalizationCheckResult) -> CannibalizationCheckOut:
    return CannibalizationCheckOut(
        buffer_meters=res.buffer_meters,
        has_conflict=res.has_conflict,
        nearest_live_site_m=res.nearest_live_site_m,
        operational_site_conflicts=[
            OperationalSiteConflictOut(
                inventory_site_id=c.inventory_site_id,
                name=c.name,
                operational_status=c.operational_status,
                distance_m=c.distance_m,
            )
            for c in res.operational_site_conflicts
        ],
        approved_ring_conflicts=[
            ApprovedRingConflictOut(
                ring_id=c.ring_id,
                ring_code=c.ring_code,
                name=c.name,
                status=c.status,
                distance_m=c.distance_m,
            )
            for c in res.approved_ring_conflicts
        ],
    )


def _serialize_ring(
    ring: SearchRing,
    *,
    demand_lead_ids: list[uuid.UUID],
    candidate_count: int = 0,
    cannibalization: CannibalizationCheckResult | None = None,
) -> SearchRingResponse:
    lng, lat = extract_lng_lat(ring.center_point)
    assert lng is not None and lat is not None
    return SearchRingResponse(
        id=ring.id,
        ring_code=ring.ring_code,
        name=ring.name,
        country_code=ring.country_code,
        city_county=ring.city_county,
        center_lat=lat,
        center_lng=lng,
        radius_meters=ring.radius_meters,
        custom_boundary=to_geojson_geometry(ring.custom_boundary),
        status=ring.status,
        priority_rank=ring.priority_rank,
        min_buffer_meters=ring.min_buffer_meters,
        nearest_live_site_m=ring.nearest_live_site_m,
        target_monthly_rent_cap=ring.target_monthly_rent_cap,
        currency_code=ring.currency_code,
        owner_user_id=ring.owner_user_id,
        approved_by=ring.approved_by,
        approved_at=ring.approved_at,
        created_at=ring.created_at,
        demand_lead_ids=demand_lead_ids,
        candidate_count=candidate_count,
        cannibalization_check=_to_cannibalization_out(cannibalization)
        if cannibalization is not None
        else None,
    )


def _ring_snapshot(ring: SearchRing) -> dict:
    lng, lat = extract_lng_lat(ring.center_point)
    return {
        "ring_code": ring.ring_code,
        "name": ring.name,
        "status": ring.status.value,
        "center_lat": lat,
        "center_lng": lng,
        "radius_meters": ring.radius_meters,
        "min_buffer_meters": ring.min_buffer_meters,
        "nearest_live_site_m": ring.nearest_live_site_m,
        "priority_rank": ring.priority_rank,
        "approved_by": str(ring.approved_by) if ring.approved_by else None,
        "approved_at": ring.approved_at.isoformat() if ring.approved_at else None,
    }


async def _get_linked_lead_ids(db: AsyncSession, ring_id: uuid.UUID) -> list[uuid.UUID]:
    rows = (
        await db.execute(
            select(SearchRingLead.demand_lead_id).where(SearchRingLead.search_ring_id == ring_id)
        )
    ).scalars().all()
    return list(rows)


async def _get_candidate_count(db: AsyncSession, ring_id: uuid.UUID) -> int:
    count = await db.scalar(
        select(func.count(SiteCandidate.id)).where(SiteCandidate.search_ring_id == ring_id)
    )
    return int(count or 0)


async def _link_leads_to_ring(
    db: AsyncSession,
    ring_id: uuid.UUID,
    lead_ids: list[uuid.UUID],
    *,
    replace: bool = False,
) -> list[uuid.UUID]:
    unique_ids = list(dict.fromkeys(lead_ids))
    if unique_ids:
        found = (
            await db.execute(select(DemandLead).where(DemandLead.id.in_(unique_ids)))
        ).scalars().all()
        found_map = {lead.id: lead for lead in found}
        missing = [str(lid) for lid in unique_ids if lid not in found_map]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Demand lead(s) not found: {', '.join(missing)}",
            )
    else:
        found_map = {}

    if replace:
        await db.execute(delete(SearchRingLead).where(SearchRingLead.search_ring_id == ring_id))

    existing_ids = set(await _get_linked_lead_ids(db, ring_id))
    for lid in unique_ids:
        if lid not in existing_ids:
            db.add(SearchRingLead(search_ring_id=ring_id, demand_lead_id=lid))
        lead = found_map[lid]
        if lead.status in (DemandLeadStatus.NEW, DemandLeadStatus.VALIDATED):
            lead.status = DemandLeadStatus.ASSIGNED_TO_RING

    await db.flush()
    return await _get_linked_lead_ids(db, ring_id)


@router.get("", response_model=list[SearchRingResponse])
async def list_search_rings(
    status_filter: SearchRingStatus | None = Query(default=None, alias="status"),
    city_county: str | None = Query(default=None),
    owner_user_id: uuid.UUID | None = Query(default=None),
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[SearchRingResponse]:
    stmt = select(SearchRing).order_by(SearchRing.priority_rank.asc(), SearchRing.created_at.desc())
    if status_filter is not None:
        stmt = stmt.where(SearchRing.status == status_filter)
    if city_county is not None:
        stmt = stmt.where(
            SearchRing.city_county.ilike(escape_like_pattern(city_county.strip()), escape="\\")
        )
    if owner_user_id is not None:
        stmt = stmt.where(SearchRing.owner_user_id == owner_user_id)

    rings = (await db.execute(stmt)).scalars().all()
    if not rings:
        return []

    ring_ids = [r.id for r in rings]
    lead_links = (
        await db.execute(
            select(SearchRingLead.search_ring_id, SearchRingLead.demand_lead_id).where(
                SearchRingLead.search_ring_id.in_(ring_ids)
            )
        )
    ).all()
    leads_by_ring: dict[uuid.UUID, list[uuid.UUID]] = {rid: [] for rid in ring_ids}
    for rid, lid in lead_links:
        leads_by_ring[rid].append(lid)

    cand_counts_rows = (
        await db.execute(
            select(SiteCandidate.search_ring_id, func.count(SiteCandidate.id))
            .where(SiteCandidate.search_ring_id.in_(ring_ids))
            .group_by(SiteCandidate.search_ring_id)
        )
    ).all()
    cand_counts = {rid: int(cnt) for rid, cnt in cand_counts_rows}

    return [
        _serialize_ring(
            ring,
            demand_lead_ids=leads_by_ring.get(ring.id, []),
            candidate_count=cand_counts.get(ring.id, 0),
        )
        for ring in rings
    ]


@router.get("/{ring_id}", response_model=SearchRingResponse)
async def get_search_ring(
    ring_id: uuid.UUID,
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")
    lng, lat = extract_lng_lat(ring.center_point)
    assert lng is not None and lat is not None
    cannib = await check_ring_cannibalization(
        db,
        lng=lng,
        lat=lat,
        buffer_meters=ring.min_buffer_meters,
        exclude_ring_id=ring.id,
    )
    return _serialize_ring(
        ring,
        demand_lead_ids=await _get_linked_lead_ids(db, ring.id),
        candidate_count=await _get_candidate_count(db, ring.id),
        cannibalization=cannib,
    )


@router.get("/{ring_id}/cannibalization-check", response_model=CannibalizationCheckOut)
async def get_ring_cannibalization_check(
    ring_id: uuid.UUID,
    buffer_meters: int | None = Query(default=None, ge=100, le=50000),
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> CannibalizationCheckOut:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")
    lng, lat = extract_lng_lat(ring.center_point)
    assert lng is not None and lat is not None
    res = await check_ring_cannibalization(
        db,
        lng=lng,
        lat=lat,
        buffer_meters=buffer_meters or ring.min_buffer_meters,
        exclude_ring_id=ring.id,
    )
    return _to_cannibalization_out(res)


@router.post("", response_model=SearchRingResponse, status_code=status.HTTP_201_CREATED)
async def create_search_ring(
    body: SearchRingCreate,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    existing_code = await db.scalar(
        select(SearchRing.id).where(SearchRing.ring_code == body.ring_code.strip())
    )
    if existing_code is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Search ring with ring_code '{body.ring_code}' already exists",
        )

    boundary_wkt: str | None = None
    if body.custom_boundary is not None:
        try:
            boundary_wkt = wkt_polygon_from_geojson(body.custom_boundary)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
            ) from exc

    cannib = await check_ring_cannibalization(
        db,
        lng=body.center_lng,
        lat=body.center_lat,
        buffer_meters=body.min_buffer_meters,
    )

    ring = SearchRing(
        ring_code=body.ring_code.strip(),
        name=body.name.strip(),
        country_code=body.country_code.upper(),
        city_county=body.city_county.strip(),
        center_point=wkt_point(body.center_lng, body.center_lat),
        radius_meters=body.radius_meters,
        custom_boundary=boundary_wkt,
        status=SearchRingStatus.PROPOSED,
        priority_rank=body.priority_rank,
        min_buffer_meters=body.min_buffer_meters,
        nearest_live_site_m=cannib.nearest_live_site_m,
        target_monthly_rent_cap=body.target_monthly_rent_cap,
        currency_code=body.currency_code.upper(),
        owner_user_id=body.owner_user_id or current_user.id,
    )
    db.add(ring)
    await db.flush()

    linked_ids = await _link_leads_to_ring(db, ring.id, body.demand_lead_ids, replace=False)
    await db.refresh(ring)

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_CREATED",
        actor_user_id=current_user.id,
        after={
            **_ring_snapshot(ring),
            "demand_lead_ids": [str(lid) for lid in linked_ids],
            "cannibalization_has_conflict": cannib.has_conflict,
        },
    )
    await db.commit()
    await db.refresh(ring)

    return _serialize_ring(
        ring,
        demand_lead_ids=linked_ids,
        candidate_count=0,
        cannibalization=cannib,
    )


@router.patch("/{ring_id}", response_model=SearchRingResponse)
async def update_search_ring(
    ring_id: uuid.UUID,
    body: SearchRingUpdate,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")

    before = _ring_snapshot(ring)
    updates = body.model_dump(exclude_unset=True)

    approving_now = (
        "status" in updates
        and updates["status"] == SearchRingStatus.APPROVED
        and ring.status != SearchRingStatus.APPROVED
    )
    if approving_now and current_user.role != UserRole.ADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only ADMIN can approve a Search Ring",
        )

    if "center_lat" in updates or "center_lng" in updates:
        lat = updates.pop("center_lat")
        lng = updates.pop("center_lng")
        ring.center_point = wkt_point(lng, lat)

    if "custom_boundary" in updates:
        boundary = updates.pop("custom_boundary")
        if boundary is None:
            ring.custom_boundary = None
        else:
            try:
                ring.custom_boundary = wkt_polygon_from_geojson(boundary)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
                ) from exc

    demand_lead_ids_update = updates.pop("demand_lead_ids", None)

    if "currency_code" in updates and updates["currency_code"] is not None:
        updates["currency_code"] = updates["currency_code"].upper()

    for field, value in updates.items():
        setattr(ring, field, value)

    if approving_now:
        ring.approved_by = current_user.id
        ring.approved_at = datetime.now(UTC)

    await db.flush()
    await db.refresh(ring)

    lng, lat = extract_lng_lat(ring.center_point)
    assert lng is not None and lat is not None
    cannib = await check_ring_cannibalization(
        db,
        lng=lng,
        lat=lat,
        buffer_meters=ring.min_buffer_meters,
        exclude_ring_id=ring.id,
    )
    ring.nearest_live_site_m = cannib.nearest_live_site_m

    if demand_lead_ids_update is not None:
        linked_ids = await _link_leads_to_ring(db, ring.id, demand_lead_ids_update, replace=True)
    else:
        linked_ids = await _get_linked_lead_ids(db, ring.id)

    await db.flush()
    after = _ring_snapshot(ring)

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_APPROVED" if approving_now else "RING_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after={**after, "cannibalization_has_conflict": cannib.has_conflict},
    )
    await db.commit()
    await db.refresh(ring)

    return _serialize_ring(
        ring,
        demand_lead_ids=linked_ids,
        candidate_count=await _get_candidate_count(db, ring.id),
        cannibalization=cannib,
    )


@router.post("/{ring_id}/approve", response_model=SearchRingResponse)
async def approve_search_ring(
    ring_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ADMIN_ONLY)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")
    if ring.status == SearchRingStatus.CANCELLED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot approve a CANCELLED search ring",
        )

    before = _ring_snapshot(ring)
    lng, lat = extract_lng_lat(ring.center_point)
    assert lng is not None and lat is not None
    cannib = await check_ring_cannibalization(
        db,
        lng=lng,
        lat=lat,
        buffer_meters=ring.min_buffer_meters,
        exclude_ring_id=ring.id,
    )

    ring.status = SearchRingStatus.APPROVED
    ring.approved_by = current_user.id
    ring.approved_at = datetime.now(UTC)
    ring.nearest_live_site_m = cannib.nearest_live_site_m
    await db.flush()

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_APPROVED",
        actor_user_id=current_user.id,
        before=before,
        after={**_ring_snapshot(ring), "cannibalization_has_conflict": cannib.has_conflict},
    )
    await db.commit()
    await db.refresh(ring)

    return _serialize_ring(
        ring,
        demand_lead_ids=await _get_linked_lead_ids(db, ring.id),
        candidate_count=await _get_candidate_count(db, ring.id),
        cannibalization=cannib,
    )


@router.post("/{ring_id}/leads", response_model=SearchRingResponse)
async def link_search_ring_leads(
    ring_id: uuid.UUID,
    body: SearchRingLeadsLinkRequest,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")

    before_ids = await _get_linked_lead_ids(db, ring.id)
    after_ids = await _link_leads_to_ring(db, ring.id, body.demand_lead_ids, replace=False)

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_LEADS_LINKED",
        actor_user_id=current_user.id,
        before={"demand_lead_ids": [str(lid) for lid in before_ids]},
        after={"demand_lead_ids": [str(lid) for lid in after_ids]},
    )
    await db.commit()
    await db.refresh(ring)

    return _serialize_ring(
        ring,
        demand_lead_ids=after_ids,
        candidate_count=await _get_candidate_count(db, ring.id),
    )


@router.delete("/{ring_id}/leads/{lead_id}", response_model=SearchRingResponse)
async def unlink_search_ring_lead(
    ring_id: uuid.UUID,
    lead_id: uuid.UUID,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> SearchRingResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")

    before_ids = await _get_linked_lead_ids(db, ring.id)
    await db.execute(
        delete(SearchRingLead).where(
            SearchRingLead.search_ring_id == ring.id,
            SearchRingLead.demand_lead_id == lead_id,
        )
    )
    await db.flush()
    after_ids = await _get_linked_lead_ids(db, ring.id)

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_LEAD_UNLINKED",
        actor_user_id=current_user.id,
        before={"demand_lead_ids": [str(lid) for lid in before_ids]},
        after={"demand_lead_ids": [str(lid) for lid in after_ids]},
    )
    await db.commit()
    await db.refresh(ring)

    return _serialize_ring(
        ring,
        demand_lead_ids=after_ids,
        candidate_count=await _get_candidate_count(db, ring.id),
    )


@router.post(
    "/{ring_id}/comparison-memo",
    response_model=ComparisonMemoResponse,
    dependencies=[
        Depends(
            rate_limit_user(
                bucket="ai_comparison_memo",
                limit_setting="ai_rate_limit_requests",
            )
        )
    ],
)
async def create_comparison_memo(
    ring_id: uuid.UUID,
    body: ComparisonMemoRequest | None = None,
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> ComparisonMemoResponse:
    ring = await db.get(SearchRing, ring_id)
    if ring is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found")

    mask_pii = current_user.role == UserRole.VIEWER
    try:
        memo = await generate_executive_comparison_memo(
            db,
            ring,
            candidate_ids=body.candidate_ids if body else None,
            mask_pii=mask_pii,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(exc),
        ) from exc

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="COMPARISON_MEMO_GENERATED",
        actor_user_id=current_user.id,
        actor_type=AuditActorType.AI_AGENT
        if memo.provider == "gemini"
        else AuditActorType.SYSTEM,
        after={
            "provider": memo.provider,
            "model": memo.model,
            "candidate_codes": [c.candidate_code for c in memo.candidates],
            "recommended_candidate_code": memo.recommended_candidate_code,
            "pii_masked": memo.pii_masked,
        },
    )
    await db.commit()
    return memo
