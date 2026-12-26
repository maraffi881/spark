from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.config import Settings
from app.db import async_session_factory
from app.main import app
from app.models.site_planner import (
    ActivityAuditLog,
    Organization,
    ScoutSubmission,
    SiteCandidate,
    SiteMedia,
)
from app.seed import DEV_PASSWORD, sid
from app.services import enrichment as enrichment_service
from app.services.enrichment import (
    enrich_candidate,
    parse_overpass_response,
    parse_pvgis_response,
)
from app.services.voice_ai import (
    extract_fields_fallback,
    extract_voice_submission,
    normalize_kenyan_phone,
    parse_gemini_extraction_json,
)
from app.storage import LocalStorageBackend, get_storage_backend


async def _login_headers(client: AsyncClient, email: str) -> dict[str, str]:
    resp = await client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


# ---------------------------------------------------------------------------
# Pure Unit Tests: Voice AI & PVGIS / Overpass Parsers
# ---------------------------------------------------------------------------


def test_voice_ai_fallback_swahili_english_parser():
    assert normalize_kenyan_phone("0712 345 678") == "+254712345678"
    assert normalize_kenyan_phone("254722111222") == "+254722111222"

    res = extract_fields_fallback(
        audio_bytes=b"OggS-fake-audio-bytes",
        transcript_hint=(
            "Habari, mwenyewe Grace Muthoni phone 0722 987 654 asking rent 95k KES "
            "for 420 sqm corner plot karibu na stage. Kuna mafuriko kidogo na kivuli upande wa east."
        ),
        quick_fields={"knockout_flags": {"ROAD_RESERVE": True}},
        site_name="Kasarani Test Corner",
    )

    assert res.provider == "stub_fallback"
    assert res.landlord_name == "Grace Muthoni"
    assert res.landlord_phone == "+254722987654"
    assert res.asking_rent_kes == 95000.0
    assert res.estimated_sqm == 420.0
    assert "SEVERE_FLOOD_RISK" in res.risk_flags
    assert "PERMANENT_SHADING_25PCT" in res.risk_flags
    assert "ROAD_RESERVE" in res.risk_flags
    assert res.language_detected == "sw-en"
    assert res.missing_or_low_confidence == []


@pytest.mark.asyncio
async def test_voice_ai_gemini_mocked_and_error_fallback():
    gemini_json = json.dumps(
        {
            "transcript": "Hapa ni Embakasi stage, landlord ni Samuel Ochieng, namba 0711223344, kodi ni 80,000 KES kwa 380 sqm.",
            "landlord_name": "Samuel Ochieng",
            "landlord_phone": "0711223344",
            "asking_rent_kes": 80000,
            "estimated_sqm": 380,
            "observations": "Flat murram plot near Embakasi matatu stage, KPLC 3-phase transformer 30m away.",
            "risk_flags": ["BLACK_COTTON_SOIL"],
            "language_detected": "sw-en",
            "confidence": 0.93,
            "missing_or_low_confidence": [],
        }
    )

    def _ok_handler(request: httpx.Request) -> httpx.Response:
        assert "generateContent" in str(request.url)
        assert request.url.params.get("key") == "test-gemini-key"
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {"content": {"parts": [{"text": f"```json\n{gemini_json}\n```"}]}}
                ]
            },
        )

    settings = Settings(gemini_api_key="test-gemini-key", gemini_model="gemini-2.5-flash")
    async with httpx.AsyncClient(transport=httpx.MockTransport(_ok_handler)) as mock_client:
        result = await extract_voice_submission(
            audio_bytes=b"\x1a\x45\xdf\xa3fake-webm",
            audio_mime_type="audio/webm",
            site_name="Embakasi Stage Plot",
            settings=settings,
            http_client=mock_client,
        )

    assert result.provider == "gemini"
    assert result.landlord_name == "Samuel Ochieng"
    assert result.landlord_phone == "+254711223344"
    assert result.asking_rent_kes == 80000.0
    assert result.estimated_sqm == 380.0
    assert result.risk_flags == ["BLACK_COTTON_SOIL"]
    assert result.confidence == 0.93

    # Verify direct fenced-JSON parser
    parsed = parse_gemini_extraction_json(f"```json\n{gemini_json}\n```")
    assert parsed["landlord_phone"] == "+254711223344"

    # Verify clean fallback when Gemini returns 503
    def _err_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, json={"error": "overloaded"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(_err_handler)) as err_client:
        fallback = await extract_voice_submission(
            audio_bytes=b"fake-audio",
            audio_mime_type="audio/webm",
            quick_notes="Owner Peter Njoroge asking 75000 KES for 350 sqm",
            settings=settings,
            http_client=err_client,
        )
    assert fallback.provider == "stub_fallback"
    assert fallback.landlord_name == "Peter Njoroge"
    assert fallback.asking_rent_kes == 75000.0
    assert fallback.error_note is not None


def test_pvgis_and_overpass_parsers():
    pvgis_sample = {
        "inputs": {
            "mounting_system": {
                "fixed": {
                    "slope": {"value": 4, "optimal": True},
                    "azimuth": {"value": 0, "optimal": True},
                }
            }
        },
        "outputs": {
            "totals": {
                "fixed": {
                    "E_y": 1684.5,
                    "H(i)_y": 2142.8,
                }
            },
            "monthly": {
                "fixed": [
                    {"month": 1, "H(i)_m": 195.4},
                    {"month": 2, "H(i)_m": 188.2},
                ]
            },
        },
    }
    pvgis_out = parse_pvgis_response(pvgis_sample)
    assert pvgis_out["status"] == "ok"
    assert pvgis_out["pvgis_kwh_m2_yr"] == 2142.8
    assert pvgis_out["pvgis_pv_yield_kwh_kwp_yr"] == 1684.5
    assert pvgis_out["pvgis_optimal_tilt_deg"] == 4.0
    assert len(pvgis_out["pvgis_monthly_kwh_m2"]) == 2

    origin_lat, origin_lng = -1.2215, 36.8992
    overpass_sample = {
        "elements": [
            {
                "type": "node",
                "id": 101,
                "lat": -1.2210,
                "lon": 36.8995,
                "tags": {"amenity": "marketplace", "name": "Kasarani Fresh Market"},
            },
            {
                "type": "way",
                "id": 202,
                "center": {"lat": -1.2222, "lon": 36.8985},
                "tags": {"amenity": "fuel", "name": "TotalEnergies Mwiki"},
            },
            {
                "type": "node",
                "id": 303,
                "lat": -1.2218,
                "lon": 36.8998,
                "tags": {"highway": "bus_stop", "name": "Mwiki Junction Stage"},
            },
            {
                "type": "node",
                "id": 404,
                "lat": -1.2200,
                "lon": 36.9001,
                "tags": {"amenity": "hospital", "name": "St. Francis Clinic"},
            },
            # Distant POI (>550m) should be filtered out
            {
                "type": "node",
                "id": 505,
                "lat": -1.2350,
                "lon": 36.9150,
                "tags": {"amenity": "fuel", "name": "Far Away Fuel"},
            },
        ]
    }
    osm_out = parse_overpass_response(overpass_sample, origin_lat, origin_lng, max_radius_m=500)
    assert osm_out["status"] == "ok"
    assert osm_out["poi_counts_500m"] == {
        "market": 1,
        "fuel_station": 1,
        "transit_stop": 1,
        "hospital": 1,
        "total": 4,
    }
    assert all("Far Away Fuel" not in label for label in osm_out["nearby_osm_pois"])
    assert osm_out["osm_pois_500m"][0]["distance_m"] <= osm_out["osm_pois_500m"][-1]["distance_m"]


# ---------------------------------------------------------------------------
# Integration Tests: Idempotent Scout Intake, Apply AI Draft & GIS Enrichment
# ---------------------------------------------------------------------------


@pytest.fixture
def tmp_storage(tmp_path: Path):
    backend = LocalStorageBackend(tmp_path / "scout_vault")

    async def _override():
        return backend

    app.dependency_overrides[get_storage_backend] = _override
    yield backend
    app.dependency_overrides.pop(get_storage_backend, None)


@pytest.mark.asyncio
async def test_scout_submission_multipart_idempotency_and_ai_draft_apply(
    client: AsyncClient, tmp_storage: LocalStorageBackend
):
    _ = tmp_storage
    scout_headers = await _login_headers(client, "scout@voltbay.ke")
    acq_headers = await _login_headers(client, "acq@voltbay.ke")
    viewer_headers = await _login_headers(client, "investor@voltbay.ke")

    ring1_id = str(sid("ring:KE-NBO-R001"))
    client_local_id = str(uuid.uuid4())
    captured_at = datetime.now(UTC).isoformat()

    created_candidate_id: uuid.UUID | None = None
    created_submission_id: uuid.UUID | None = None
    created_org_id: uuid.UUID | None = None

    payload = {
        "client_local_id": client_local_id,
        "search_ring_id": ring1_id,
        "name": "Mwiki Hardware Corner Lot",
        "address_description": "Opposite Mwiki bus stage",
        "lat": -1.2219,
        "lng": 36.8989,
        "gps_accuracy_m": 11.5,
        "captured_offline_at": captured_at,
        "channel": "MOBILE_PWA",
        "landlord_name": "James Kamau",
        "landlord_phone": "0715 555 019",
        "asking_rent_kes": 88000,
        "estimated_sqm": 410,
        "quick_notes": "Clean murram yard with 3-phase transformer pole 20m away. Slight mafuriko risk in corner.",
        "knockout_flags": {"SEVERE_FLOOD_RISK": True},
        "photo_metadata": [
            {"media_tag": "STREET_ACCESS", "exif_lat": -1.2219, "exif_lng": 36.8989},
            {"media_tag": "LOT_INTERIOR", "exif_lat": -1.2219, "exif_lng": 36.8989},
            {"media_tag": "TRANSFORMER_POLE", "exif_lat": -1.2219, "exif_lng": 36.8989},
        ],
    }

    try:
        # VIEWER is forbidden from submitting scout data
        viewer_resp = await client.post(
            "/api/v1/scout/submissions",
            headers=viewer_headers,
            json=payload,
        )
        assert viewer_resp.status_code == 403

        files = [
            ("photos", ("street.jpg", b"\xff\xd8\xff\xe0street-photo", "image/jpeg")),
            ("photos", ("interior.jpg", b"\xff\xd8\xff\xe0interior-photo", "image/jpeg")),
            ("photos", ("pole.jpg", b"\xff\xd8\xff\xe0pole-photo", "image/jpeg")),
            ("voice_note", ("memo.webm", b"\x1a\x45\xdf\xa3voice-memo-bytes", "audio/webm")),
        ]

        # 1. Initial offline sync submission -> 201 Created
        resp1 = await client.post(
            "/api/v1/scout/submissions",
            headers=scout_headers,
            data={"payload": json.dumps(payload)},
            files=files,
        )
        assert resp1.status_code == 201, resp1.text
        body1 = resp1.json()
        assert body1["idempotent_replay"] is False
        sub1 = body1["submission"]
        cand1 = body1["candidate"]
        created_submission_id = uuid.UUID(sub1["id"])
        created_candidate_id = uuid.UUID(cand1["id"])

        assert cand1["stage"] == "DRAFT_INTAKE"
        assert sub1["client_local_id"] == client_local_id
        assert sub1["review_status"] == "RAW"
        assert sub1["voice_media_id"] is not None
        assert len(sub1["media"]) == 4  # 3 photos + 1 voice note
        assert "SKY_VIEW_SHADING" in sub1["missing_items"]
        assert "NEIGHBORS" in sub1["missing_items"]
        assert "STREET_ACCESS" not in sub1["missing_items"]

        ai_payload = sub1["ai_extracted_payload"]
        assert ai_payload["landlord_name"] == "James Kamau"
        assert ai_payload["landlord_phone"] == "+254715555019"
        assert ai_payload["asking_rent_kes"] == 88000.0
        assert ai_payload["estimated_sqm"] == 410.0
        assert "SEVERE_FLOOD_RISK" in ai_payload["risk_flags"]

        # Verify voice media streams cleanly through authenticated /api/v1/media/{id}
        voice_dl = await client.get(
            f"/api/v1/media/{sub1['voice_media_id']}",
            headers=acq_headers,
        )
        assert voice_dl.status_code == 200
        assert voice_dl.content == b"\x1a\x45\xdf\xa3voice-memo-bytes"

        # 2. Idempotent duplicate retry with exact same client_local_id -> 200 OK, zero duplicates
        resp2 = await client.post(
            "/api/v1/scout/submissions",
            headers=scout_headers,
            data={"payload": json.dumps(payload)},
            files=files,
        )
        assert resp2.status_code == 200, resp2.text
        body2 = resp2.json()
        assert body2["idempotent_replay"] is True
        assert body2["submission"]["id"] == sub1["id"]
        assert body2["candidate"]["id"] == cand1["id"]

        async with async_session_factory() as session:
            media_count = len(
                (
                    await session.execute(
                        select(SiteMedia).where(SiteMedia.candidate_id == created_candidate_id)
                    )
                )
                .scalars()
                .all()
            )
        assert media_count == 4

        # 3. RBAC: FIELD_SCOUT cannot apply AI draft; ACQUISITION_MGR can
        scout_apply = await client.post(
            f"/api/v1/scout/submissions/{sub1['id']}/apply-ai-draft",
            headers=scout_headers,
            json={"advance_to_knockout_review": True},
        )
        assert scout_apply.status_code == 403

        unique_landlord = f"James Kamau {uuid.uuid4().hex[:6]}"
        apply_resp = await client.post(
            f"/api/v1/scout/submissions/{sub1['id']}/apply-ai-draft",
            headers=acq_headers,
            json={
                "landlord_name": unique_landlord,
                "landlord_phone": "0715 555 019",
                "asking_rent_kes": 90000,
                "estimated_sqm": 425,
                "observations": "Verified murram yard; drainage culvert needs engineer review.",
                "risk_flags": ["SEVERE_FLOOD_RISK"],
                "apply_risk_flags_to_knockouts": True,
                "advance_to_knockout_review": True,
            },
        )
        assert apply_resp.status_code == 200, apply_resp.text
        applied = apply_resp.json()
        assert applied["landlord_org_created"] is True
        assert applied["landlord_org_id"] is not None
        created_org_id = uuid.UUID(applied["landlord_org_id"])
        assert applied["knockouts_flagged"] == ["SEVERE_FLOOD_RISK"]
        assert applied["submission"]["review_status"] == "VERIFIED"
        assert applied["candidate"]["stage"] == "KNOCKOUT_REVIEW"
        assert applied["candidate"]["knockout_status"] == "FAILED"
        assert float(applied["candidate"]["asking_rent_monthly"]) == 90000.0
        assert float(applied["candidate"]["usable_area_sqm"]) == 425.0
        assert float(applied["candidate"]["cost_delta_3yr_local"]) == 90000.0 * 36

        # Verify audit log recorded SCOUT_SUBMISSION_SYNCED & SCOUT_AI_DRAFT_APPLIED
        async with async_session_factory() as session:
            actions = (
                await session.execute(
                    select(ActivityAuditLog.action).where(
                        ActivityAuditLog.entity_id == created_candidate_id
                    )
                )
            ).scalars().all()
        assert "SCOUT_SUBMISSION_SYNCED" in actions
        assert "SCOUT_AI_DRAFT_APPLIED" in actions
    finally:
        async with async_session_factory() as session:
            if created_submission_id is not None:
                await session.execute(
                    delete(ScoutSubmission).where(ScoutSubmission.id == created_submission_id)
                )
            if created_candidate_id is not None:
                await session.execute(
                    delete(ActivityAuditLog).where(
                        ActivityAuditLog.entity_id == created_candidate_id
                    )
                )
                await session.execute(
                    delete(SiteCandidate).where(SiteCandidate.id == created_candidate_id)
                )
            if created_org_id is not None:
                await session.execute(
                    delete(Organization).where(Organization.id == created_org_id)
                )
            await session.commit()


@pytest.mark.asyncio
async def test_gis_auto_enrichment_endpoint_and_graceful_degradation(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
):
    acq_headers = await _login_headers(client, "acq@voltbay.ke")
    cand_c_id = str(sid("candidate:KE-NBO-R001-C"))

    async def _mock_pvgis_ok(*_args, **_kwargs):
        return {
            "status": "ok",
            "pvgis_kwh_m2_yr": 2155.4,
            "pvgis_pv_yield_kwh_kwp_yr": 1692.0,
            "pvgis_optimal_tilt_deg": 4.0,
            "pvgis_optimal_azimuth_deg": 0.0,
            "pvgis_monthly_kwh_m2": [{"month": 1, "kwh_m2": 190.0}],
        }

    async def _mock_overpass_ok(*_args, **_kwargs):
        return {
            "status": "ok",
            "osm_pois_500m": [
                {
                    "name": "Sunton Fresh Market",
                    "category": "market",
                    "subtype": "marketplace",
                    "distance_m": 110,
                    "osm_id": "node/1",
                },
                {
                    "name": "Sunton Stage Stop",
                    "category": "transit_stop",
                    "subtype": "bus_stop",
                    "distance_m": 85,
                    "osm_id": "node/2",
                },
            ],
            "nearby_osm_pois": [
                "Sunton Stage Stop (Transit, 85 m)",
                "Sunton Fresh Market (Market, 110 m)",
            ],
            "poi_counts_500m": {
                "market": 1,
                "fuel_station": 0,
                "transit_stop": 1,
                "hospital": 0,
                "total": 2,
            },
        }

    monkeypatch.setattr(enrichment_service, "fetch_pvgis_irradiance", _mock_pvgis_ok)
    monkeypatch.setattr(enrichment_service, "fetch_overpass_pois", _mock_overpass_ok)

    resp = await client.post(f"/api/v1/candidates/{cand_c_id}/enrich", headers=acq_headers)
    assert resp.status_code == 200, resp.text
    cand = resp.json()
    enr = cand["auto_enrichment_json"]
    assert enr["pvgis_kwh_m2_yr"] == 2155.4
    assert enr["pvgis_optimal_tilt_deg"] == 4.0
    assert enr["poi_counts_500m"]["total"] == 2
    assert "Sunton Fresh Market (Market, 110 m)" in enr["nearby_osm_pois"]
    assert isinstance(enr["nearest_live_site_m"], int)
    assert enr["nearest_live_site"]["inventory_site_id"] == "VB-KE-NBO-001"
    assert enr["sources"]["pvgis"]["status"] == "ok"
    assert enr["sources"]["osm_overpass"]["status"] == "ok"
    assert enr["sources"]["postgis"]["status"] == "ok"

    # Now simulate upstream timeout/degradation and ensure prior cached values survive cleanly
    async def _mock_pvgis_degraded(*_args, **_kwargs):
        return {"status": "degraded", "error": "PVGIS lookup unavailable (ReadTimeout)"}

    async def _mock_overpass_degraded(*_args, **_kwargs):
        return {"status": "degraded", "error": "OSM Overpass lookup unavailable (ReadTimeout)"}

    monkeypatch.setattr(enrichment_service, "fetch_pvgis_irradiance", _mock_pvgis_degraded)
    monkeypatch.setattr(enrichment_service, "fetch_overpass_pois", _mock_overpass_degraded)

    async with async_session_factory() as session:
        row = await session.get(SiteCandidate, uuid.UUID(cand_c_id))
        assert row is not None
        merged = await enrich_candidate(session, row, commit=True)

    assert merged["pvgis_kwh_m2_yr"] == 2155.4  # Preserved cached solar data
    assert merged["sources"]["pvgis"]["status"] == "degraded"
    assert merged["sources"]["osm_overpass"]["status"] == "degraded"
    assert merged["sources"]["postgis"]["status"] == "ok"
