from __future__ import annotations

import asyncio
import logging
import math
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db import AppMode, get_session_factory
from app.models.enums import AuditActorType
from app.models.site_planner import SiteCandidate
from app.services.audit import record_audit_log
from app.services.spatial import check_graveyard_proximity, extract_lng_lat

logger = logging.getLogger(__name__)

DEFAULT_POI_RADIUS_M = 500


def haversine_distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    r = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2.0) ** 2
    return round(2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a)), 1)


def parse_pvgis_response(payload: dict[str, Any]) -> dict[str, Any]:
    """Parse PVGIS PVcalc JSON payload into normalized annual irradiance & optimal tilt."""
    outputs = payload.get("outputs") or {}
    totals = outputs.get("totals") or {}
    fixed_totals = totals.get("fixed") or {}

    # H(i)_y is annual global in-plane irradiation (kWh/m2/yr); E_y is annual PV output (kWh/kWp/yr)
    irradiance_raw = fixed_totals.get("H(i)_y")
    if irradiance_raw is None:
        # Some PVGIS radiation endpoints use H(h)_y
        irradiance_raw = fixed_totals.get("H(h)_y")
    if irradiance_raw is None:
        raise ValueError("PVGIS payload missing outputs.totals.fixed['H(i)_y']")

    pvgis_kwh_m2_yr = round(float(irradiance_raw), 1)
    pv_yield = (
        round(float(fixed_totals["E_y"]), 1)
        if fixed_totals.get("E_y") is not None
        else None
    )

    inputs = payload.get("inputs") or {}
    mounting = (inputs.get("mounting_system") or {}).get("fixed") or {}
    slope_obj = mounting.get("slope") or {}
    azimuth_obj = mounting.get("azimuth") or {}

    optimal_tilt = (
        round(float(slope_obj["value"]), 1)
        if isinstance(slope_obj, dict) and slope_obj.get("value") is not None
        else None
    )
    optimal_azimuth = (
        round(float(azimuth_obj["value"]), 1)
        if isinstance(azimuth_obj, dict) and azimuth_obj.get("value") is not None
        else None
    )

    monthly_raw = (outputs.get("monthly") or {}).get("fixed") or []
    monthly_irradiance: list[dict[str, Any]] = []
    if isinstance(monthly_raw, list):
        for entry in monthly_raw:
            if isinstance(entry, dict) and "month" in entry and "H(i)_m" in entry:
                monthly_irradiance.append(
                    {
                        "month": int(entry["month"]),
                        "kwh_m2": round(float(entry["H(i)_m"]), 1),
                    }
                )

    return {
        "status": "ok",
        "pvgis_kwh_m2_yr": pvgis_kwh_m2_yr,
        "pvgis_pv_yield_kwh_kwp_yr": pv_yield,
        "pvgis_optimal_tilt_deg": optimal_tilt,
        "pvgis_optimal_azimuth_deg": optimal_azimuth,
        "pvgis_monthly_kwh_m2": monthly_irradiance,
    }


def _classify_osm_element(tags: dict[str, Any]) -> tuple[str, str]:
    amenity = str(tags.get("amenity") or "").lower()
    shop = str(tags.get("shop") or "").lower()
    highway = str(tags.get("highway") or "").lower()
    public_transport = str(tags.get("public_transport") or "").lower()

    if amenity == "marketplace" or shop in {"supermarket", "mall", "convenience"}:
        return "market", amenity or shop
    if amenity == "fuel":
        return "fuel_station", "fuel"
    if highway == "bus_stop" or amenity in {"bus_station", "taxi"} or public_transport in {"station", "stop_position", "platform"}:
        return "transit_stop", amenity or highway or public_transport
    if amenity in {"hospital", "clinic", "doctors", "pharmacy"}:
        return "hospital", amenity
    return "other", amenity or shop or highway or "poi"


def parse_overpass_response(
    payload: dict[str, Any],
    origin_lat: float,
    origin_lng: float,
    max_radius_m: int = DEFAULT_POI_RADIUS_M,
) -> dict[str, Any]:
    """Parse Overpass API JSON elements into categorized POIs within max_radius_m."""
    elements = payload.get("elements")
    if not isinstance(elements, list):
        raise TypeError("Overpass payload missing 'elements' list")

    pois: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()

    for elem in elements:
        if not isinstance(elem, dict):
            continue
        tags = elem.get("tags") or {}
        if not isinstance(tags, dict) or not tags:
            continue

        lat = elem.get("lat")
        lng = elem.get("lon")
        if (lat is None or lng is None) and isinstance(elem.get("center"), dict):
            lat = elem["center"].get("lat")
            lng = elem["center"].get("lon")
        if lat is None or lng is None:
            continue

        category, subtype = _classify_osm_element(tags)
        if category == "other":
            continue

        dist_m = haversine_distance_m(origin_lat, origin_lng, float(lat), float(lng))
        if dist_m > max_radius_m + 50:
            continue

        raw_name = str(tags.get("name") or tags.get("brand") or tags.get("operator") or "").strip()
        display_name = raw_name or f"Unnamed {subtype.replace('_', ' ').title()}"

        dedupe_key = (category, display_name.lower())
        if dedupe_key in seen_keys:
            continue
        seen_keys.add(dedupe_key)

        pois.append(
            {
                "name": display_name,
                "category": category,
                "subtype": subtype,
                "distance_m": round(dist_m),
                "osm_id": f"{elem.get('type', 'node')}/{elem.get('id', '')}",
            }
        )

    pois.sort(key=lambda item: item["distance_m"])
    capped = pois[:20]

    counts = {
        "market": sum(1 for p in capped if p["category"] == "market"),
        "fuel_station": sum(1 for p in capped if p["category"] == "fuel_station"),
        "transit_stop": sum(1 for p in capped if p["category"] == "transit_stop"),
        "hospital": sum(1 for p in capped if p["category"] == "hospital"),
        "total": len(capped),
    }

    category_labels = {
        "market": "Market",
        "fuel_station": "Fuel",
        "transit_stop": "Transit",
        "hospital": "Hospital",
    }
    flat_labels = [
        f"{p['name']} ({category_labels.get(p['category'], p['category'])}, {p['distance_m']} m)"
        for p in capped[:12]
    ]

    return {
        "status": "ok",
        "osm_pois_500m": capped,
        "nearby_osm_pois": flat_labels,
        "poi_counts_500m": counts,
    }


def build_overpass_query(lat: float, lng: float, radius_m: int = DEFAULT_POI_RADIUS_M) -> str:
    lat_f = float(lat)
    lng_f = float(lng)
    if not (math.isfinite(lat_f) and math.isfinite(lng_f)) or not (
        -90.0 <= lat_f <= 90.0 and -180.0 <= lng_f <= 180.0
    ):
        raise ValueError("Invalid WGS84 coordinates for Overpass query")
    safe_radius = max(10, min(5000, int(radius_m)))
    return (
        f"[out:json][timeout:10];"
        f"("
        f'nwr["amenity"~"^(marketplace|fuel|bus_station|hospital|clinic)$"](around:{safe_radius},{lat_f:.6f},{lng_f:.6f});'
        f'nwr["shop"="supermarket"](around:{safe_radius},{lat_f:.6f},{lng_f:.6f});'
        f'node["highway"="bus_stop"](around:{safe_radius},{lat_f:.6f},{lng_f:.6f});'
        f");"
        f"out center 40;"
    )


async def fetch_pvgis_irradiance(
    lat: float,
    lng: float,
    *,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    cfg = settings or get_settings()
    params = {
        "lat": round(lat, 5),
        "lon": round(lng, 5),
        "peakpower": 1,
        "loss": 14,
        "optimalangles": 1,
        "outputformat": "json",
    }
    try:
        if http_client is not None:
            resp = await http_client.get(
                cfg.pvgis_api_url, params=params, timeout=cfg.enrichment_timeout_seconds
            )
        else:
            async with httpx.AsyncClient(timeout=cfg.enrichment_timeout_seconds) as client:
                resp = await client.get(cfg.pvgis_api_url, params=params)
        resp.raise_for_status()
        return parse_pvgis_response(resp.json())
    except Exception as exc:  # noqa: BLE001
        logger.warning("PVGIS lookup degraded for (%.5f, %.5f): %s", lat, lng, exc)
        return {
            "status": "degraded",
            "error": f"PVGIS lookup unavailable ({type(exc).__name__})",
        }


async def fetch_overpass_pois(
    lat: float,
    lng: float,
    *,
    radius_m: int = DEFAULT_POI_RADIUS_M,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> dict[str, Any]:
    cfg = settings or get_settings()
    query = build_overpass_query(lat, lng, radius_m=radius_m)
    headers = {
        "Accept": "application/json",
        "User-Agent": "VoltBay-Site-Planner/1.0 (https://voltbay.ke)",
    }
    try:
        if http_client is not None:
            resp = await http_client.post(
                cfg.overpass_api_url,
                data={"data": query},
                headers=headers,
                timeout=cfg.enrichment_timeout_seconds,
            )
        else:
            async with httpx.AsyncClient(timeout=cfg.enrichment_timeout_seconds) as client:
                resp = await client.post(cfg.overpass_api_url, data={"data": query}, headers=headers)
        resp.raise_for_status()
        return parse_overpass_response(resp.json(), lat, lng, max_radius_m=radius_m)
    except Exception as exc:  # noqa: BLE001
        logger.warning("Overpass POI lookup degraded for (%.5f, %.5f): %s", lat, lng, exc)
        return {
            "status": "degraded",
            "error": f"OSM Overpass lookup unavailable ({type(exc).__name__})",
        }


async def fetch_internal_postgis_enrichment(
    db: AsyncSession,
    *,
    lat: float,
    lng: float,
    exclude_candidate_id: uuid.UUID | None = None,
    graveyard_radius_m: int = 50,
) -> dict[str, Any]:
    """Compute nearest live/building VoltBay site, nearest approved ring, and 50m graveyard hits."""
    nearest_live_row = (
        await db.execute(
            text(
                """
                SELECT
                    o.inventory_site_id,
                    o.name,
                    o.operational_status::text AS operational_status,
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
            ),
            {"lng": lng, "lat": lat},
        )
    ).mappings().first()

    nearest_ring_row = (
        await db.execute(
            text(
                """
                SELECT
                    r.id,
                    r.ring_code,
                    r.name,
                    r.status::text AS status,
                    ROUND(
                        ST_Distance(
                            r.center_point,
                            ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                        )
                    )::int AS distance_m
                FROM site_planner.search_rings r
                WHERE r.status IN ('APPROVED', 'SCOUTING', 'SITE_LOCKED')
                ORDER BY distance_m ASC
                LIMIT 1
                """
            ),
            {"lng": lng, "lat": lat},
        )
    ).mappings().first()

    graveyard_hits = await check_graveyard_proximity(
        db,
        lng=lng,
        lat=lat,
        radius_meters=graveyard_radius_m,
        exclude_candidate_id=exclude_candidate_id,
    )

    return {
        "status": "ok",
        "nearest_live_site_m": int(nearest_live_row["distance_m"]) if nearest_live_row else None,
        "nearest_live_site": (
            {
                "inventory_site_id": nearest_live_row["inventory_site_id"],
                "name": nearest_live_row["name"],
                "operational_status": nearest_live_row["operational_status"],
                "distance_m": int(nearest_live_row["distance_m"]),
            }
            if nearest_live_row
            else None
        ),
        "nearest_approved_ring_m": int(nearest_ring_row["distance_m"]) if nearest_ring_row else None,
        "nearest_approved_ring": (
            {
                "ring_id": str(nearest_ring_row["id"]),
                "ring_code": nearest_ring_row["ring_code"],
                "name": nearest_ring_row["name"],
                "status": nearest_ring_row["status"],
                "distance_m": int(nearest_ring_row["distance_m"]),
            }
            if nearest_ring_row
            else None
        ),
        "graveyard_hits_50m": [
            {
                "candidate_id": str(h.candidate_id),
                "candidate_code": h.candidate_code,
                "name": h.name,
                "distance_m": h.distance_m,
                "graveyard_reason_codes": h.graveyard_reason_codes,
                "graveyard_notes": h.graveyard_notes,
                "rejected_at": h.rejected_at.isoformat() if h.rejected_at else None,
            }
            for h in graveyard_hits
        ],
    }


async def enrich_candidate(
    db: AsyncSession,
    candidate: SiteCandidate,
    *,
    settings: Settings | None = None,
    http_client: httpx.AsyncClient | None = None,
    actor_user_id: uuid.UUID | None = None,
    commit: bool = True,
) -> dict[str, Any]:
    """Run PVGIS, OSM Overpass (500m), and PostGIS enrichment and cache in auto_enrichment_json."""
    cfg = settings or get_settings()
    lng, lat = extract_lng_lat(candidate.location_point)
    if lng is None or lat is None:
        raise ValueError("Candidate has no location_point for GIS enrichment")

    # Run external HTTP lookups concurrently
    pvgis_res, osm_res = await asyncio.gather(
        fetch_pvgis_irradiance(lat, lng, settings=cfg, http_client=http_client),
        fetch_overpass_pois(lat, lng, radius_m=DEFAULT_POI_RADIUS_M, settings=cfg, http_client=http_client),
    )

    postgis_res = await fetch_internal_postgis_enrichment(
        db,
        lat=lat,
        lng=lng,
        exclude_candidate_id=candidate.id,
        graveyard_radius_m=cfg.graveyard_proximity_meters,
    )

    # Preserve non-enrichment keys like rejection_history and prior valid cached values if degraded
    merged: dict[str, Any] = dict(candidate.auto_enrichment_json or {})
    merged["enriched_at"] = datetime.now(UTC).isoformat()
    merged["coordinates"] = {"lat": round(lat, 6), "lng": round(lng, 6)}

    sources: dict[str, Any] = {
        "pvgis": {"status": pvgis_res.get("status", "degraded")},
        "osm_overpass": {"status": osm_res.get("status", "degraded")},
        "postgis": {"status": "ok"},
    }

    if pvgis_res.get("status") == "ok":
        merged["pvgis_kwh_m2_yr"] = pvgis_res["pvgis_kwh_m2_yr"]
        merged["pvgis_pv_yield_kwh_kwp_yr"] = pvgis_res["pvgis_pv_yield_kwh_kwp_yr"]
        merged["pvgis_optimal_tilt_deg"] = pvgis_res["pvgis_optimal_tilt_deg"]
        merged["pvgis_optimal_azimuth_deg"] = pvgis_res["pvgis_optimal_azimuth_deg"]
        if pvgis_res.get("pvgis_monthly_kwh_m2"):
            merged["pvgis_monthly_kwh_m2"] = pvgis_res["pvgis_monthly_kwh_m2"]
    elif pvgis_res.get("error"):
        sources["pvgis"]["error"] = pvgis_res["error"]

    if osm_res.get("status") == "ok":
        merged["osm_pois_500m"] = osm_res["osm_pois_500m"]
        merged["nearby_osm_pois"] = osm_res["nearby_osm_pois"]
        merged["poi_counts_500m"] = osm_res["poi_counts_500m"]
    elif osm_res.get("error"):
        sources["osm_overpass"]["error"] = osm_res["error"]

    merged["nearest_live_site_m"] = postgis_res["nearest_live_site_m"]
    merged["nearest_live_site"] = postgis_res["nearest_live_site"]
    merged["nearest_approved_ring_m"] = postgis_res["nearest_approved_ring_m"]
    merged["nearest_approved_ring"] = postgis_res["nearest_approved_ring"]
    merged["graveyard_hits_50m"] = postgis_res["graveyard_hits_50m"]
    merged["sources"] = sources

    candidate.auto_enrichment_json = merged
    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="AUTO_ENRICHMENT_COMPLETED",
        actor_user_id=actor_user_id,
        actor_type=AuditActorType.HUMAN if actor_user_id else AuditActorType.SYSTEM,
        after={
            "pvgis_kwh_m2_yr": merged.get("pvgis_kwh_m2_yr"),
            "poi_total_500m": (merged.get("poi_counts_500m") or {}).get("total"),
            "nearest_live_site_m": merged.get("nearest_live_site_m"),
            "graveyard_hits_50m_count": len(postgis_res["graveyard_hits_50m"]),
            "sources": sources,
        },
    )

    if commit:
        await db.commit()
        await db.refresh(candidate)

    return merged


async def run_background_enrichment(candidate_id: uuid.UUID, mode: AppMode = "live") -> None:
    """Background-safe wrapper that uses the active mode's DB session and never propagates errors."""
    cfg = get_settings()
    if not cfg.enrichment_background_enabled:
        return
    try:
        session_factory = get_session_factory(mode)
        async with session_factory() as session:
            candidate = await session.get(SiteCandidate, candidate_id)
            if candidate is None:
                return
            await enrich_candidate(session, candidate, settings=cfg, commit=True)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "Background GIS enrichment failed for candidate %s (mode=%s): %s",
            candidate_id,
            mode,
            exc,
        )
