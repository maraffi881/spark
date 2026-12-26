from __future__ import annotations

import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, require_roles
from app.db import get_db
from app.models.enums import CandidateStage, DecisionTier, SearchRingStatus, UserRole
from app.models.site_planner import User
from app.schemas.domain import GeoJsonFeature, MapGeoJsonResponse
from app.services.security import escape_like_pattern

router = APIRouter(prefix="/api/v1/map", tags=["map"])

ALL_MAP_LAYERS = (
    "demand_leads",
    "search_rings",
    "active_candidates",
    "graveyard_lots",
    "operational_sites",
)


def _parse_layers(layers: list[str] | None) -> list[str]:
    if not layers:
        return list(ALL_MAP_LAYERS)
    parsed: list[str] = []
    for entry in layers:
        for item in entry.split(","):
            name = item.strip().lower()
            if name:
                parsed.append(name)
    invalid = [name for name in parsed if name not in ALL_MAP_LAYERS]
    if invalid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unsupported map layer(s): {invalid}. Valid layers: {list(ALL_MAP_LAYERS)}",
        )
    return list(dict.fromkeys(parsed))


def _as_float(val: Any) -> float | None:
    return float(val) if val is not None else None


@router.get("/geojson", response_model=MapGeoJsonResponse)
async def get_map_geojson(
    layers: list[str] | None = Query(
        default=None,
        description=(
            "Comma-separated or repeated layer names: "
            "demand_leads, search_rings, active_candidates, graveyard_lots, operational_sites"
        ),
    ),
    city_county: str | None = Query(default=None),
    search_ring_id: uuid.UUID | None = Query(default=None),
    decision_tier: DecisionTier | None = Query(default=None),
    stage: CandidateStage | None = Query(default=None),
    ring_status: SearchRingStatus | None = Query(default=None),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> MapGeoJsonResponse:
    active_layers = _parse_layers(layers)
    features: list[GeoJsonFeature] = []
    counts: dict[str, int] = {layer: 0 for layer in active_layers}
    safe_city = escape_like_pattern(city_county.strip()) if city_county is not None else None

    # 1. Demand Leads
    if "demand_leads" in active_layers:
        dl_where = ["COALESCE(dl.area_polygon, dl.location_point) IS NOT NULL"]
        dl_params: dict[str, Any] = {}
        if safe_city is not None:
            dl_where.append(r"dl.city_county ILIKE :city_county ESCAPE '\'")
            dl_params["city_county"] = safe_city
        rows = (
            await db.execute(
                text(
                    f"""
                    SELECT
                        dl.id,
                        dl.title,
                        dl.city_county,
                        dl.source_type::text AS source_type,
                        dl.status::text AS status,
                        dl.estimated_daily_riders,
                        dl.bike_count_0800,
                        dl.bike_count_1300,
                        dl.bike_count_1800,
                        ST_AsGeoJSON(COALESCE(dl.area_polygon, dl.location_point)::geometry) AS geom_json
                    FROM site_planner.demand_leads dl
                    WHERE {' AND '.join(dl_where)}
                    ORDER BY dl.created_at DESC
                    """
                ),
                dl_params,
            )
        ).mappings().all()
        for row in rows:
            features.append(
                GeoJsonFeature(
                    id=f"demand_leads:{row['id']}",
                    geometry=json.loads(row["geom_json"]),
                    properties={
                        "layer": "demand_leads",
                        "entity_id": str(row["id"]),
                        "title": row["title"],
                        "city_county": row["city_county"],
                        "source_type": row["source_type"],
                        "status": row["status"],
                        "estimated_daily_riders": row["estimated_daily_riders"],
                        "bike_count_0800": row["bike_count_0800"],
                        "bike_count_1300": row["bike_count_1300"],
                        "bike_count_1800": row["bike_count_1800"],
                    },
                )
            )
        counts["demand_leads"] = len(rows)

    # 2. Search Rings
    if "search_rings" in active_layers:
        sr_where = ["1 = 1"]
        sr_params: dict[str, Any] = {}
        if safe_city is not None:
            sr_where.append(r"sr.city_county ILIKE :city_county ESCAPE '\'")
            sr_params["city_county"] = safe_city
        if search_ring_id is not None:
            sr_where.append("sr.id = :ring_id")
            sr_params["ring_id"] = search_ring_id
        if ring_status is not None:
            sr_where.append("sr.status::text = :ring_status")
            sr_params["ring_status"] = ring_status.value
        rows = (
            await db.execute(
                text(
                    f"""
                    SELECT
                        sr.id,
                        sr.ring_code,
                        sr.name,
                        sr.city_county,
                        sr.status::text AS status,
                        sr.priority_rank,
                        sr.radius_meters,
                        sr.min_buffer_meters,
                        sr.nearest_live_site_m,
                        sr.target_monthly_rent_cap,
                        sr.currency_code,
                        ST_X(sr.center_point::geometry) AS center_lng,
                        ST_Y(sr.center_point::geometry) AS center_lat,
                        ST_AsGeoJSON(COALESCE(sr.custom_boundary, sr.center_point)::geometry) AS geom_json
                    FROM site_planner.search_rings sr
                    WHERE {' AND '.join(sr_where)}
                    ORDER BY sr.priority_rank ASC, sr.created_at DESC
                    """
                ),
                sr_params,
            )
        ).mappings().all()
        for row in rows:
            features.append(
                GeoJsonFeature(
                    id=f"search_rings:{row['id']}",
                    geometry=json.loads(row["geom_json"]),
                    properties={
                        "layer": "search_rings",
                        "entity_id": str(row["id"]),
                        "ring_code": row["ring_code"],
                        "name": row["name"],
                        "city_county": row["city_county"],
                        "status": row["status"],
                        "priority_rank": row["priority_rank"],
                        "radius_meters": row["radius_meters"],
                        "min_buffer_meters": row["min_buffer_meters"],
                        "nearest_live_site_m": row["nearest_live_site_m"],
                        "target_monthly_rent_cap": _as_float(row["target_monthly_rent_cap"]),
                        "currency_code": row["currency_code"],
                        "center_lng": float(row["center_lng"]),
                        "center_lat": float(row["center_lat"]),
                    },
                )
            )
        counts["search_rings"] = len(rows)

    # 3. Active Candidates (all non-graveyard stages; scoped for FIELD_SCOUT)
    if "active_candidates" in active_layers:
        ac_where = ["c.stage <> 'REJECTED_GRAVEYARD'"]
        ac_params: dict[str, Any] = {}
        if current_user.role == UserRole.FIELD_SCOUT:
            ac_where.append(
                """(
                    c.scouted_by = :scout_user_id
                    OR sr.owner_user_id = :scout_user_id
                    OR EXISTS (
                        SELECT 1 FROM site_planner.scout_submissions ss
                        WHERE ss.candidate_id = c.id AND ss.submitted_by = :scout_user_id
                    )
                )"""
            )
            ac_params["scout_user_id"] = current_user.id
        if safe_city is not None:
            ac_where.append(r"sr.city_county ILIKE :city_county ESCAPE '\'")
            ac_params["city_county"] = safe_city
        if search_ring_id is not None:
            ac_where.append("c.search_ring_id = :ring_id")
            ac_params["ring_id"] = search_ring_id
        if decision_tier is not None:
            ac_where.append("c.decision_tier::text = :decision_tier")
            ac_params["decision_tier"] = decision_tier.value
        if stage is not None:
            ac_where.append("c.stage::text = :stage")
            ac_params["stage"] = stage.value
        rows = (
            await db.execute(
                text(
                    f"""
                    SELECT
                        c.id,
                        c.candidate_code,
                        c.search_ring_id,
                        c.name,
                        c.stage::text AS stage,
                        c.knockout_status::text AS knockout_status,
                        c.decision_tier::text AS decision_tier,
                        c.provisional_score,
                        c.score_completeness_pct,
                        c.final_score,
                        c.asking_rent_monthly,
                        c.currency_code,
                        c.cost_delta_3yr_local,
                        c.cost_delta_3yr_usd,
                        c.usable_area_sqm,
                        c.is_host_site_partner,
                        c.inventory_site_id,
                        ST_AsGeoJSON(c.location_point::geometry) AS geom_json
                    FROM site_planner.site_candidates c
                    JOIN site_planner.search_rings sr ON sr.id = c.search_ring_id
                    WHERE {' AND '.join(ac_where)}
                    ORDER BY c.created_at DESC
                    """
                ),
                ac_params,
            )
        ).mappings().all()
        for row in rows:
            features.append(
                GeoJsonFeature(
                    id=f"active_candidates:{row['id']}",
                    geometry=json.loads(row["geom_json"]),
                    properties={
                        "layer": "active_candidates",
                        "entity_id": str(row["id"]),
                        "candidate_code": row["candidate_code"],
                        "search_ring_id": str(row["search_ring_id"]),
                        "name": row["name"],
                        "stage": row["stage"],
                        "knockout_status": row["knockout_status"],
                        "decision_tier": row["decision_tier"],
                        "provisional_score": _as_float(row["provisional_score"]),
                        "score_completeness_pct": _as_float(row["score_completeness_pct"]),
                        "final_score": _as_float(row["final_score"]),
                        "asking_rent_monthly": _as_float(row["asking_rent_monthly"]),
                        "currency_code": row["currency_code"],
                        "cost_delta_3yr_local": _as_float(row["cost_delta_3yr_local"]),
                        "cost_delta_3yr_usd": _as_float(row["cost_delta_3yr_usd"]),
                        "usable_area_sqm": _as_float(row["usable_area_sqm"]),
                        "is_host_site_partner": bool(row["is_host_site_partner"]),
                        "inventory_site_id": row["inventory_site_id"],
                    },
                )
            )
        counts["active_candidates"] = len(rows)

    # 4. Graveyard Lots
    if "graveyard_lots" in active_layers:
        gy_where = ["c.stage = 'REJECTED_GRAVEYARD'"]
        gy_params: dict[str, Any] = {}
        if safe_city is not None:
            gy_where.append(r"sr.city_county ILIKE :city_county ESCAPE '\'")
            gy_params["city_county"] = safe_city
        if search_ring_id is not None:
            gy_where.append("c.search_ring_id = :ring_id")
            gy_params["ring_id"] = search_ring_id
        rows = (
            await db.execute(
                text(
                    f"""
                    SELECT
                        c.id,
                        c.candidate_code,
                        c.search_ring_id,
                        c.name,
                        c.knockout_status::text AS knockout_status,
                        COALESCE(c.graveyard_reason_codes, ARRAY[]::text[]) AS graveyard_reason_codes,
                        c.graveyard_notes,
                        c.rejected_at,
                        c.asking_rent_monthly,
                        c.currency_code,
                        ST_AsGeoJSON(c.location_point::geometry) AS geom_json
                    FROM site_planner.site_candidates c
                    JOIN site_planner.search_rings sr ON sr.id = c.search_ring_id
                    WHERE {' AND '.join(gy_where)}
                    ORDER BY c.rejected_at DESC NULLS LAST
                    """
                ),
                gy_params,
            )
        ).mappings().all()
        for row in rows:
            features.append(
                GeoJsonFeature(
                    id=f"graveyard_lots:{row['id']}",
                    geometry=json.loads(row["geom_json"]),
                    properties={
                        "layer": "graveyard_lots",
                        "entity_id": str(row["id"]),
                        "candidate_code": row["candidate_code"],
                        "search_ring_id": str(row["search_ring_id"]),
                        "name": row["name"],
                        "knockout_status": row["knockout_status"],
                        "graveyard_reason_codes": list(row["graveyard_reason_codes"] or []),
                        "graveyard_notes": row["graveyard_notes"],
                        "rejected_at": row["rejected_at"].isoformat()
                        if row["rejected_at"] is not None
                        else None,
                        "asking_rent_monthly": _as_float(row["asking_rent_monthly"]),
                        "currency_code": row["currency_code"],
                    },
                )
            )
        counts["graveyard_lots"] = len(rows)

    # 5. Operational Sites Mirror (Building / Live / Decommissioned)
    if "operational_sites" in active_layers:
        rows = (
            await db.execute(
                text(
                    """
                    SELECT
                        o.inventory_site_id,
                        o.name,
                        o.operational_status::text AS operational_status,
                        o.charging_bays,
                        o.avg_daily_utilization_pct,
                        o.avg_daily_kwh,
                        o.last_synced_at,
                        ST_AsGeoJSON(o.location_point::geometry) AS geom_json
                    FROM site_planner.operational_sites_mirror o
                    ORDER BY o.inventory_site_id ASC
                    """
                )
            )
        ).mappings().all()
        for row in rows:
            features.append(
                GeoJsonFeature(
                    id=f"operational_sites:{row['inventory_site_id']}",
                    geometry=json.loads(row["geom_json"]),
                    properties={
                        "layer": "operational_sites",
                        "entity_id": row["inventory_site_id"],
                        "inventory_site_id": row["inventory_site_id"],
                        "name": row["name"],
                        "operational_status": row["operational_status"],
                        "charging_bays": row["charging_bays"],
                        "avg_daily_utilization_pct": _as_float(row["avg_daily_utilization_pct"]),
                        "avg_daily_kwh": _as_float(row["avg_daily_kwh"]),
                        "last_synced_at": row["last_synced_at"].isoformat()
                        if row["last_synced_at"] is not None
                        else None,
                    },
                )
            )
        counts["operational_sites"] = len(rows)

    return MapGeoJsonResponse(
        features=features,
        metadata={
            "active_layers": active_layers,
            "counts_by_layer": counts,
            "total_features": len(features),
        },
    )
