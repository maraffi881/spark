from __future__ import annotations

import math
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from geoalchemy2.shape import to_shape
from shapely import wkt as shapely_wkt
from shapely.geometry import mapping, shape
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

MAX_POLYGON_VERTICES = 5000


def _validate_wgs84(lng: float, lat: float) -> tuple[float, float]:
    lng_f = float(lng)
    lat_f = float(lat)
    if not (math.isfinite(lng_f) and math.isfinite(lat_f)):
        raise ValueError("Coordinates must be finite numbers")
    if not (-180.0 <= lng_f <= 180.0) or not (-90.0 <= lat_f <= 90.0):
        raise ValueError(f"Coordinates out of WGS84 bounds: ({lng_f}, {lat_f})")
    return lng_f, lat_f


def wkt_point(lng: float, lat: float) -> str:
    lng_f, lat_f = _validate_wgs84(lng, lat)
    return f"SRID=4326;POINT({lng_f} {lat_f})"


def wkt_polygon_from_geojson(geojson_geom: dict[str, Any]) -> str:
    geom = shape(geojson_geom)
    if geom.geom_type != "Polygon":
        raise ValueError(f"Expected GeoJSON Polygon geometry, got '{geom.geom_type}'")
    if not geom.is_valid:
        raise ValueError("Invalid GeoJSON Polygon geometry")
    vertex_count = len(geom.exterior.coords) + sum(len(ring.coords) for ring in geom.interiors)
    if vertex_count > MAX_POLYGON_VERTICES:
        raise ValueError(
            f"GeoJSON Polygon exceeds maximum allowed vertices ({MAX_POLYGON_VERTICES})"
        )
    minx, miny, maxx, maxy = geom.bounds
    _validate_wgs84(minx, miny)
    _validate_wgs84(maxx, maxy)
    return f"SRID=4326;{geom.wkt}"


def extract_lng_lat(wkb_element: Any | None) -> tuple[float | None, float | None]:
    if wkb_element is None:
        return None, None
    if isinstance(wkb_element, str):
        wkt_str = wkb_element.split(";", 1)[1] if ";" in wkb_element else wkb_element
        geom = shapely_wkt.loads(wkt_str)
    else:
        geom = to_shape(wkb_element)
    return float(geom.x), float(geom.y)


def to_geojson_geometry(wkb_element: Any | None) -> dict[str, Any] | None:
    if wkb_element is None:
        return None
    geom = to_shape(wkb_element)
    return dict(mapping(geom))


@dataclass(frozen=True)
class GraveyardProximityHit:
    candidate_id: uuid.UUID
    candidate_code: str
    name: str
    distance_m: float
    graveyard_reason_codes: list[str]
    graveyard_notes: str | None
    rejected_at: datetime | None


@dataclass(frozen=True)
class OperationalSiteConflict:
    inventory_site_id: str
    name: str
    operational_status: str
    distance_m: float


@dataclass(frozen=True)
class ApprovedRingConflict:
    ring_id: uuid.UUID
    ring_code: str
    name: str
    status: str
    distance_m: float


@dataclass(frozen=True)
class CannibalizationCheckResult:
    buffer_meters: int
    has_conflict: bool
    nearest_live_site_m: int | None
    operational_site_conflicts: list[OperationalSiteConflict]
    approved_ring_conflicts: list[ApprovedRingConflict]


async def check_graveyard_proximity(
    db: AsyncSession,
    *,
    lng: float,
    lat: float,
    radius_meters: int = 50,
    exclude_candidate_id: uuid.UUID | None = None,
) -> list[GraveyardProximityHit]:
    """Return previously rejected (Graveyard) lots within `radius_meters` of (lng, lat)."""
    exclude_clause = "AND c.id <> :exclude_id" if exclude_candidate_id is not None else ""
    query = text(
        f"""
        SELECT
            c.id,
            c.candidate_code,
            c.name,
            ROUND(
                ST_Distance(
                    c.location_point,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                )::numeric,
                2
            ) AS distance_m,
            COALESCE(c.graveyard_reason_codes, ARRAY[]::text[]) AS graveyard_reason_codes,
            c.graveyard_notes,
            c.rejected_at
        FROM site_planner.site_candidates c
        WHERE c.stage = 'REJECTED_GRAVEYARD'
          {exclude_clause}
          AND ST_DWithin(
              c.location_point,
              ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
              :radius_m
          )
        ORDER BY distance_m ASC
        """
    )
    params: dict[str, Any] = {
        "lng": lng,
        "lat": lat,
        "radius_m": radius_meters,
    }
    if exclude_candidate_id is not None:
        params["exclude_id"] = exclude_candidate_id
    result = await db.execute(query, params)
    hits: list[GraveyardProximityHit] = []
    for row in result.mappings().all():
        hits.append(
            GraveyardProximityHit(
                candidate_id=row["id"],
                candidate_code=row["candidate_code"],
                name=row["name"],
                distance_m=float(row["distance_m"]),
                graveyard_reason_codes=list(row["graveyard_reason_codes"] or []),
                graveyard_notes=row["graveyard_notes"],
                rejected_at=row["rejected_at"],
            )
        )
    return hits


async def check_ring_cannibalization(
    db: AsyncSession,
    *,
    lng: float,
    lat: float,
    buffer_meters: int = 1500,
    exclude_ring_id: uuid.UUID | None = None,
) -> CannibalizationCheckResult:
    """Check overlap against BUILDING/LIVE operational sites and active APPROVED Search Rings."""
    op_conflicts_query = text(
        """
        SELECT
            o.inventory_site_id,
            o.name,
            o.operational_status::text AS operational_status,
            ROUND(
                ST_Distance(
                    o.location_point,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                )::numeric,
                2
            ) AS distance_m
        FROM site_planner.operational_sites_mirror o
        WHERE o.operational_status IN ('BUILDING', 'LIVE')
          AND ST_DWithin(
              o.location_point,
              ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
              :buffer_m
          )
        ORDER BY distance_m ASC
        """
    )
    op_rows = (
        await db.execute(
            op_conflicts_query,
            {"lng": lng, "lat": lat, "buffer_m": buffer_meters},
        )
    ).mappings().all()
    op_conflicts = [
        OperationalSiteConflict(
            inventory_site_id=row["inventory_site_id"],
            name=row["name"],
            operational_status=row["operational_status"],
            distance_m=float(row["distance_m"]),
        )
        for row in op_rows
    ]

    nearest_live_query = text(
        """
        SELECT
            ROUND(
                ST_Distance(
                    o.location_point,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                )
            )::int AS distance_m
        FROM site_planner.operational_sites_mirror o
        WHERE o.operational_status IN ('BUILDING', 'LIVE')
        ORDER BY distance_m ASC
        LIMIT 1
        """
    )
    nearest_live_m = await db.scalar(nearest_live_query, {"lng": lng, "lat": lat})

    exclude_ring_clause = "AND r.id <> :exclude_ring_id" if exclude_ring_id is not None else ""
    ring_conflicts_query = text(
        f"""
        SELECT
            r.id,
            r.ring_code,
            r.name,
            r.status::text AS status,
            ROUND(
                ST_Distance(
                    r.center_point,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                )::numeric,
                2
            ) AS distance_m
        FROM site_planner.search_rings r
        WHERE r.status IN ('APPROVED', 'SCOUTING', 'SITE_LOCKED')
          {exclude_ring_clause}
          AND ST_DWithin(
              r.center_point,
              ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography,
              :buffer_m
          )
        ORDER BY distance_m ASC
        """
    )
    ring_params: dict[str, Any] = {
        "lng": lng,
        "lat": lat,
        "buffer_m": buffer_meters,
    }
    if exclude_ring_id is not None:
        ring_params["exclude_ring_id"] = exclude_ring_id
    ring_rows = (await db.execute(ring_conflicts_query, ring_params)).mappings().all()
    ring_conflicts = [
        ApprovedRingConflict(
            ring_id=row["id"],
            ring_code=row["ring_code"],
            name=row["name"],
            status=row["status"],
            distance_m=float(row["distance_m"]),
        )
        for row in ring_rows
    ]

    return CannibalizationCheckResult(
        buffer_meters=buffer_meters,
        has_conflict=bool(op_conflicts or ring_conflicts),
        nearest_live_site_m=int(nearest_live_m) if nearest_live_m is not None else None,
        operational_site_conflicts=op_conflicts,
        approved_ring_conflicts=ring_conflicts,
    )
