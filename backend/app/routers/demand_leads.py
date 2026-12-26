from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, PIPELINE_WRITERS, SCOUT_SUBMITTERS, require_roles
from app.db import get_db
from app.models.enums import DemandLeadStatus, DemandSourceType
from app.models.site_planner import DemandLead, Organization, SearchRingLead, User
from app.schemas.domain import DemandLeadCreate, DemandLeadResponse, DemandLeadUpdate
from app.services.audit import record_audit_log
from app.services.security import escape_like_pattern
from app.services.spatial import (
    extract_lng_lat,
    to_geojson_geometry,
    wkt_point,
    wkt_polygon_from_geojson,
)

router = APIRouter(prefix="/api/v1/demand-leads", tags=["demand-leads"])


def _serialize_lead(lead: DemandLead) -> DemandLeadResponse:
    lng, lat = extract_lng_lat(lead.location_point)
    return DemandLeadResponse(
        id=lead.id,
        title=lead.title,
        country_code=lead.country_code,
        city_county=lead.city_county,
        source_type=lead.source_type,
        source_org_id=lead.source_org_id,
        lat=lat,
        lng=lng,
        area_polygon=to_geojson_geometry(lead.area_polygon),
        bike_count_0800=lead.bike_count_0800,
        bike_count_1300=lead.bike_count_1300,
        bike_count_1800=lead.bike_count_1800,
        estimated_daily_riders=lead.estimated_daily_riders,
        interview_notes=lead.interview_notes,
        status=lead.status,
        created_by=lead.created_by,
        created_at=lead.created_at,
    )


def _lead_snapshot(lead: DemandLead) -> dict:
    lng, lat = extract_lng_lat(lead.location_point)
    return {
        "title": lead.title,
        "city_county": lead.city_county,
        "source_type": lead.source_type.value,
        "status": lead.status.value,
        "lat": lat,
        "lng": lng,
        "estimated_daily_riders": lead.estimated_daily_riders,
    }


@router.get("", response_model=list[DemandLeadResponse])
async def list_demand_leads(
    status_filter: DemandLeadStatus | None = Query(default=None, alias="status"),
    source_type: DemandSourceType | None = Query(default=None),
    city_county: str | None = Query(default=None),
    search_ring_id: uuid.UUID | None = Query(default=None),
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[DemandLeadResponse]:
    stmt = select(DemandLead).order_by(DemandLead.created_at.desc())
    if search_ring_id is not None:
        stmt = stmt.join(
            SearchRingLead, SearchRingLead.demand_lead_id == DemandLead.id
        ).where(SearchRingLead.search_ring_id == search_ring_id)
    if status_filter is not None:
        stmt = stmt.where(DemandLead.status == status_filter)
    if source_type is not None:
        stmt = stmt.where(DemandLead.source_type == source_type)
    if city_county is not None:
        stmt = stmt.where(
            DemandLead.city_county.ilike(escape_like_pattern(city_county.strip()), escape="\\")
        )

    rows = (await db.execute(stmt)).scalars().all()
    return [_serialize_lead(row) for row in rows]


@router.get("/{lead_id}", response_model=DemandLeadResponse)
async def get_demand_lead(
    lead_id: uuid.UUID,
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> DemandLeadResponse:
    lead = await db.get(DemandLead, lead_id)
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Demand lead not found")
    return _serialize_lead(lead)


@router.post("", response_model=DemandLeadResponse, status_code=status.HTTP_201_CREATED)
async def create_demand_lead(
    body: DemandLeadCreate,
    current_user: User = Depends(require_roles(*SCOUT_SUBMITTERS)),
    db: AsyncSession = Depends(get_db),
) -> DemandLeadResponse:
    if body.source_org_id is not None:
        org = await db.get(Organization, body.source_org_id)
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Source organization not found"
            )

    polygon_wkt: str | None = None
    if body.area_polygon is not None:
        try:
            polygon_wkt = wkt_polygon_from_geojson(body.area_polygon)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
            ) from exc

    lead = DemandLead(
        title=body.title,
        country_code=body.country_code.upper(),
        city_county=body.city_county,
        source_type=body.source_type,
        source_org_id=body.source_org_id,
        location_point=(
            wkt_point(body.lng, body.lat)
            if body.lat is not None and body.lng is not None
            else None
        ),
        area_polygon=polygon_wkt,
        bike_count_0800=body.bike_count_0800,
        bike_count_1300=body.bike_count_1300,
        bike_count_1800=body.bike_count_1800,
        estimated_daily_riders=body.estimated_daily_riders,
        interview_notes=body.interview_notes,
        status=body.status,
        created_by=current_user.id,
    )
    db.add(lead)
    await db.flush()
    await db.refresh(lead)

    await record_audit_log(
        db,
        entity_type="demand_lead",
        entity_id=lead.id,
        action="DEMAND_LEAD_CREATED",
        actor_user_id=current_user.id,
        after=_lead_snapshot(lead),
    )
    await db.commit()
    await db.refresh(lead)
    return _serialize_lead(lead)


@router.patch("/{lead_id}", response_model=DemandLeadResponse)
async def update_demand_lead(
    lead_id: uuid.UUID,
    body: DemandLeadUpdate,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> DemandLeadResponse:
    lead = await db.get(DemandLead, lead_id)
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Demand lead not found")

    before = _lead_snapshot(lead)
    updates = body.model_dump(exclude_unset=True)

    if "source_org_id" in updates and updates["source_org_id"] is not None:
        org = await db.get(Organization, updates["source_org_id"])
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Source organization not found"
            )

    if "lat" in updates or "lng" in updates:
        lat = updates.pop("lat", None)
        lng = updates.pop("lng", None)
        lead.location_point = wkt_point(lng, lat) if lat is not None and lng is not None else None

    if "area_polygon" in updates:
        poly = updates.pop("area_polygon")
        if poly is None:
            lead.area_polygon = None
        else:
            try:
                lead.area_polygon = wkt_polygon_from_geojson(poly)
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
                ) from exc

    if "country_code" in updates and updates["country_code"] is not None:
        updates["country_code"] = updates["country_code"].upper()

    for field, value in updates.items():
        setattr(lead, field, value)

    await db.flush()
    await db.refresh(lead)

    await record_audit_log(
        db,
        entity_type="demand_lead",
        entity_id=lead.id,
        action="DEMAND_LEAD_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after=_lead_snapshot(lead),
    )
    await db.commit()
    await db.refresh(lead)
    return _serialize_lead(lead)
