from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.config import Settings, get_settings
from app.db import async_session_factory
from app.main import app, validate_runtime_security_config
from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    MediaTag,
    OrganizationType,
    SearchRingStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    ContractLease,
    InventoryHandoffSnapshot,
    Organization,
    SearchRing,
    SiteCandidate,
)
from app.seed import DEV_PASSWORD, sid
from app.services.enrichment import build_overpass_query
from app.services.rate_limit import reset_rate_limiter
from app.services.spatial import wkt_point, wkt_polygon_from_geojson
from app.storage import LocalStorageBackend, get_storage_backend


async def _login(client: AsyncClient, email: str, password: str = DEV_PASSWORD) -> dict[str, str]:
    resp = await client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture
def tmp_storage(tmp_path: Path):
    backend = LocalStorageBackend(tmp_path / "sec_vault")

    async def _override():
        return backend

    app.dependency_overrides[get_storage_backend] = _override
    yield backend
    app.dependency_overrides.pop(get_storage_backend, None)


@pytest.mark.asyncio
async def test_field_scout_isolation_across_endpoints(client: AsyncClient) -> None:
    """FIELD_SCOUT can access own scouted candidates, but is isolated from others' candidates & sensitive tables."""
    admin_hdr = await _login(client, "admin@voltbay.ke")
    scout_hdr = await _login(client, "scout@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")

    ring1_id = sid("ring:KE-NBO-R001")
    cand_a_id = sid("candidate:KE-NBO-R001-A")
    suffix = uuid.uuid4().hex[:6].upper()

    # Acquisition Manager creates a candidate NOT scouted by scout@voltbay.ke
    other_resp = await client.post(
        "/api/v1/candidates",
        headers=acq_hdr,
        json={
            "candidate_code": f"SEC-OTHER-{suffix}",
            "search_ring_id": str(ring1_id),
            "name": f"Acq-Only Private Lot {suffix}",
            "lat": -1.2291,
            "lng": 36.8911,
            "asking_rent_monthly": 100000,
        },
    )
    assert other_resp.status_code == 201, other_resp.text
    other_cand_id = uuid.UUID(other_resp.json()["id"])

    try:
        # 1. FIELD_SCOUT cannot see Acq-only candidate in list or detail or sub-resources
        list_resp = await client.get("/api/v1/candidates", headers=scout_hdr)
        assert list_resp.status_code == 200
        returned_ids = {c["id"] for c in list_resp.json()}
        assert str(other_cand_id) not in returned_ids
        assert str(cand_a_id) in returned_ids  # scouted by scout@voltbay.ke in seed

        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/knockouts", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/scores", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/cost-delta", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/tss", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/permits", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}/media", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.post(f"/api/v1/candidates/{other_cand_id}/enrich", headers=scout_hdr)
        ).status_code == 403

        # 2. FIELD_SCOUT map geojson active_candidates excludes other user's candidate
        map_resp = await client.get(
            "/api/v1/map/geojson?layers=active_candidates", headers=scout_hdr
        )
        assert map_resp.status_code == 200
        map_cand_ids = {f["properties"]["entity_id"] for f in map_resp.json()["features"]}
        assert str(other_cand_id) not in map_cand_ids

        # 3. FIELD_SCOUT is blocked from sensitive landlord, lease, handoff, audit & memo endpoints
        assert (await client.get("/api/v1/organizations", headers=scout_hdr)).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{cand_a_id}/contracts", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{cand_a_id}/handoff-readiness", headers=scout_hdr)
        ).status_code == 403
        assert (
            await client.get(f"/api/v1/candidates/{cand_a_id}/handoff-snapshot", headers=scout_hdr)
        ).status_code == 403
        assert (await client.get("/api/v1/audit-logs", headers=scout_hdr)).status_code == 403
        assert (
            await client.post(
                f"/api/v1/search-rings/{ring1_id}/comparison-memo", headers=scout_hdr
            )
        ).status_code == 403

        # 4. ADMIN sees everything cleanly
        assert (
            await client.get(f"/api/v1/candidates/{other_cand_id}", headers=admin_hdr)
        ).status_code == 200
    finally:
        async with async_session_factory() as db:
            await db.execute(
                delete(ActivityAuditLog).where(ActivityAuditLog.entity_id == other_cand_id)
            )
            await db.execute(delete(SiteCandidate).where(SiteCandidate.id == other_cand_id))
            await db.commit()


@pytest.mark.asyncio
async def test_viewer_server_side_pii_masking_and_admin_only_guards(client: AsyncClient) -> None:
    """VIEWER receives server-side redacted Landlord/LR/Phone PII across ALL read endpoints."""
    admin_hdr = await _login(client, "admin@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    cand_a_id = sid("candidate:KE-NBO-R001-A")
    cand_c_id = sid("candidate:KE-NBO-R001-C")

    # 1. Organizations list & detail mask landlord name, contact, phone, email, KRA PIN
    orgs_resp = await client.get("/api/v1/organizations", headers=viewer_hdr)
    assert orgs_resp.status_code == 200
    orgs = orgs_resp.json()
    mwiki_org_id = str(sid("org:mwiki_landlord"))
    mwiki_org = next(o for o in orgs if o["id"] == mwiki_org_id)
    assert mwiki_org["name"] == "Masked (Investor View)"
    assert mwiki_org["primary_contact_name"] is None
    assert mwiki_org["primary_phone_e164"] is None
    assert mwiki_org["primary_email"] is None
    assert mwiki_org["tax_or_reg_id"] is None

    single_org = await client.get(f"/api/v1/organizations/{mwiki_org_id}", headers=viewer_hdr)
    assert single_org.status_code == 200
    assert single_org.json()["name"] == "Masked (Investor View)"

    # 2. Candidate detail masks parcel_lr_number for VIEWER (unmasked for ADMIN)
    admin_cand = (await client.get(f"/api/v1/candidates/{cand_a_id}", headers=admin_hdr)).json()
    assert admin_cand["parcel_lr_number"] == "LR/12715/4289"
    viewer_cand = (await client.get(f"/api/v1/candidates/{cand_a_id}", headers=viewer_hdr)).json()
    assert viewer_cand["parcel_lr_number"] is None

    # 3. Contracts endpoint masks landlord_org_name for VIEWER
    viewer_contracts = (
        await client.get(f"/api/v1/candidates/{cand_a_id}/contracts", headers=viewer_hdr)
    ).json()
    assert len(viewer_contracts) >= 1
    assert viewer_contracts[0]["landlord_org_name"] == "Masked (Investor View)"

    # 4. Scout submissions mask landlord PII inside AI payload for VIEWER
    viewer_subs = (
        await client.get(f"/api/v1/candidates/{cand_c_id}/submissions", headers=viewer_hdr)
    ).json()
    assert len(viewer_subs) >= 1
    assert viewer_subs[0]["ai_extracted_payload"]["landlord_name"] == "[REDACTED]"

    # 5. Audit logs exclude organization & auth logs for VIEWER
    viewer_logs = (await client.get("/api/v1/audit-logs?limit=100", headers=viewer_hdr)).json()
    assert all(entry["entity_type"] not in ("organization", "auth") for entry in viewer_logs)

    # 6. ADMIN-only knockout waiver & NTP graduation enforcement (non-ADMIN gets 403)
    non_admin_waive = await client.put(
        f"/api/v1/candidates/{cand_c_id}/knockouts/{KnockoutRuleCode.MIN_FOOTPRINT_250SQM.value}",
        headers=acq_hdr,
        json={
            "result": KnockoutCheckResult.WAIVED_BY_ADMIN.value,
            "evidence_note": "Trying unauthorized waiver",
        },
    )
    assert non_admin_waive.status_code == 403

    # Mandatory rationale check even for ADMIN
    no_rationale_waive = await client.put(
        f"/api/v1/candidates/{cand_c_id}/knockouts/{KnockoutRuleCode.MIN_FOOTPRINT_250SQM.value}",
        headers=admin_hdr,
        json={"result": KnockoutCheckResult.WAIVED_BY_ADMIN.value, "evidence_note": "   "},
    )
    assert no_rationale_waive.status_code == 422

    # Non-ADMIN cannot call graduate-ntp
    non_admin_ntp = await client.post(
        f"/api/v1/candidates/{cand_a_id}/graduate-ntp",
        headers=acq_hdr,
        json={},
    )
    assert non_admin_ntp.status_code == 403

    # Security response headers present on API responses
    resp = await client.get("/api/health")
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"
    assert resp.headers["referrer-policy"] == "strict-origin-when-cross-origin"


@pytest.mark.asyncio
async def test_file_upload_magic_bytes_and_dangerous_extension_blocking(
    client: AsyncClient, tmp_storage: LocalStorageBackend
) -> None:
    _ = tmp_storage
    legal_hdr = await _login(client, "legal@voltbay.ke")
    cand_c_id = sid("candidate:KE-NBO-R001-C")

    # 1. Spoofed MIME: HTML script claiming to be image/jpeg -> 415
    spoof_jpg = await client.post(
        f"/api/v1/candidates/{cand_c_id}/media",
        headers=legal_hdr,
        files={"file": ("photo.jpg", b"<html><script>alert(1)</script></html>", "image/jpeg")},
        data={"media_tag": MediaTag.LOT_INTERIOR.value},
    )
    assert spoof_jpg.status_code == 415

    # 2. Spoofed PDF: Windows PE executable claiming application/pdf -> 415
    spoof_pdf = await client.post(
        f"/api/v1/candidates/{cand_c_id}/media",
        headers=legal_hdr,
        files={"file": ("lease.pdf", b"MZ\x90\x00not-a-pdf", "application/pdf")},
        data={"media_tag": MediaTag.LEASE_PDF.value},
    )
    assert spoof_pdf.status_code == 415

    # 3. Disallowed extension (.html / .svg) even with text/plain MIME -> 415
    bad_ext = await client.post(
        f"/api/v1/candidates/{cand_c_id}/media",
        headers=legal_hdr,
        files={"file": ("evil.html", b"hello world", "text/plain")},
        data={"media_tag": MediaTag.OTHER.value},
    )
    assert bad_ext.status_code == 415

    # 4. Valid PNG passes magic-byte check & serves sandboxed CSP header on download
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake-png-body"
    ok_png = await client.post(
        f"/api/v1/candidates/{cand_c_id}/media",
        headers=legal_hdr,
        files={"file": ("site.png", png_bytes, "image/png")},
        data={"media_tag": MediaTag.LOT_INTERIOR.value},
    )
    assert ok_png.status_code == 201, ok_png.text
    media_id = ok_png.json()["id"]
    try:
        dl = await client.get(f"/api/v1/media/{media_id}", headers=legal_hdr)
        assert dl.status_code == 200
        assert "sandbox" in dl.headers["content-security-policy"]
    finally:
        await client.delete(f"/api/v1/media/{media_id}", headers=legal_hdr)


@pytest.mark.asyncio
async def test_ai_endpoint_rate_limiting_and_graduated_immutability(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    admin_hdr = await _login(client, "admin@voltbay.ke")
    ring1_id = sid("ring:KE-NBO-R001")

    # 1. Verify rate limiting returns 429 + Retry-After on AI comparison-memo endpoint
    monkeypatch.setenv("AI_RATE_LIMIT_REQUESTS", "2")
    monkeypatch.setenv("AI_RATE_LIMIT_WINDOW_SECONDS", "60")
    monkeypatch.setenv("GEMINI_API_KEY", "")
    get_settings.cache_clear()
    reset_rate_limiter()

    r1 = await client.post(f"/api/v1/search-rings/{ring1_id}/comparison-memo", headers=admin_hdr)
    r2 = await client.post(f"/api/v1/search-rings/{ring1_id}/comparison-memo", headers=admin_hdr)
    r3 = await client.post(f"/api/v1/search-rings/{ring1_id}/comparison-memo", headers=admin_hdr)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r3.status_code == 429
    assert "retry-after" in r3.headers
    assert r3.headers["x-ratelimit-limit"] == "2"
    assert r3.headers["x-ratelimit-remaining"] == "0"

    # 2. Verify graduated candidate immutability & VIEWER snapshot PII masking
    suffix = uuid.uuid4().hex[:6].upper()
    async with async_session_factory() as db:
        ring = SearchRing(
            ring_code=f"IMM-{suffix}",
            name=f"Immutability Ring {suffix}",
            country_code="KE",
            city_county="Nairobi",
            center_point=wkt_point(36.88, -1.26),
            radius_meters=500,
            status=SearchRingStatus.FULFILLED,
        )
        db.add(ring)
        await db.flush()

        org = Organization(
            name=f"Confidential Landlord {suffix}",
            org_type=OrganizationType.LANDLORD_INDIVIDUAL,
            country_code="KE",
            primary_phone_e164="+254711999888",
            kyc_status=KycStatus.VERIFIED,
        )
        db.add(org)
        await db.flush()

        cand = SiteCandidate(
            candidate_code=f"IMM-A-{suffix}",
            search_ring_id=ring.id,
            name=f"Graduated Lot {suffix}",
            location_point=wkt_point(36.881, -1.261),
            parcel_lr_number="LR/SECRET/999",
            landlord_org_id=org.id,
            stage=CandidateStage.GRADUATED_TO_INVENTORY,
            knockout_status=KnockoutStatus.PASSED,
            decision_tier=DecisionTier.GREEN,
            final_score=Decimal("88.00"),
            score_completeness_pct=Decimal("100.00"),
            inventory_site_id=f"VB-KE-TST-{suffix}",
        )
        db.add(cand)
        await db.flush()

        snap = InventoryHandoffSnapshot(
            candidate_id=cand.id,
            inventory_site_id=f"VB-KE-TST-{suffix}",
            ntp_issued_at=datetime.now(UTC),
            snapshot_payload={
                "inventory_site_id": f"VB-KE-TST-{suffix}",
                "candidate": {"parcel_lr_number": "LR/SECRET/999"},
                "landlord": {
                    "name": f"Confidential Landlord {suffix}",
                    "primary_phone_e164": "+254711999888",
                    "tax_or_reg_id": "A001234567Z",
                },
                "ntp": {"issued_by_email": "admin@voltbay.ke"},
                "integrity_sha256": "abc123",
            },
        )
        db.add(snap)
        await db.commit()
        ring_id, org_id, cand_id, snap_id = ring.id, org.id, cand.id, snap.id

    try:
        # Mutating a graduated candidate is blocked with 409
        patch_resp = await client.patch(
            f"/api/v1/candidates/{cand_id}",
            headers=admin_hdr,
            json={"name": "Tampered Name"},
        )
        assert patch_resp.status_code == 409

        contract_resp = await client.post(
            f"/api/v1/candidates/{cand_id}/contracts",
            headers=admin_hdr,
            json={
                "contract_type": ContractType.FULL_LEASE.value,
                "status": ContractStatus.ACTIVE.value,
            },
        )
        assert contract_resp.status_code == 409

        # VIEWER handoff snapshot JSON download redacts landlord PII & LR number
        viewer_hdr = await _login(client, "investor@voltbay.ke")
        snap_resp = await client.get(
            f"/api/v1/candidates/{cand_id}/handoff-snapshot", headers=viewer_hdr
        )
        assert snap_resp.status_code == 200
        sp = snap_resp.json()["snapshot_payload"]
        assert sp["pii_masked"] is True
        assert sp["landlord"]["name"] == "Masked (Investor View)"
        assert sp["landlord"]["primary_phone_e164"] is None
        assert sp["candidate"]["parcel_lr_number"] is None
        assert sp["ntp"]["issued_by_email"] is None
    finally:
        async with async_session_factory() as db:
            await db.execute(
                delete(InventoryHandoffSnapshot).where(InventoryHandoffSnapshot.id == snap_id)
            )
            await db.execute(delete(ContractLease).where(ContractLease.candidate_id == cand_id))
            await db.execute(delete(SiteCandidate).where(SiteCandidate.id == cand_id))
            await db.execute(delete(Organization).where(Organization.id == org_id))
            await db.execute(delete(SearchRing).where(SearchRing.id == ring_id))
            await db.commit()


def test_spatial_injection_bounds_and_runtime_config_guards() -> None:
    # Spatial bounds & NaN/Inf rejection
    with pytest.raises(ValueError):
        wkt_point(float("nan"), -1.2)
    with pytest.raises(ValueError):
        wkt_point(200.0, -1.2)
    with pytest.raises(ValueError):
        wkt_polygon_from_geojson({"type": "Point", "coordinates": [36.8, -1.2]})
    with pytest.raises(ValueError):
        build_overpass_query(95.0, 36.8)

    # Runtime secure config guard blocks weak/default JWT_SECRET in production
    with pytest.raises(RuntimeError):
        validate_runtime_security_config(
            Settings(require_secure_config=True, jwt_secret="short-secret")
        )
    with pytest.raises(RuntimeError):
        validate_runtime_security_config(
            Settings(
                require_secure_config=True,
                jwt_secret="change-me-in-production-use-32-plus-random-bytes",
            )
        )
    # Strong 64-char secret passes cleanly
    validate_runtime_security_config(
        Settings(require_secure_config=True, jwt_secret="a" * 64)
    )


@pytest.mark.asyncio
async def test_tailscale_malformed_header_and_health_path_redaction(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AUTH_MODE", "tailscale")
    get_settings.cache_clear()

    # Comma-injected Tailscale header rejected with 401
    bad_ts = await client.get(
        "/api/auth/me",
        headers={"Tailscale-User-Login": "admin@voltbay.ke,evil@attacker.com"},
    )
    assert bad_ts.status_code == 401

    # /api/health hides local filesystem root path in tailscale mode
    health = await client.get("/api/health")
    assert health.status_code == 200
    assert "root" not in health.json()["storage"]

    # Failed login writes AUTH_LOGIN_FAILED audit log
    bad_login = await client.post(
        "/api/auth/login",
        json={"email": "admin@voltbay.ke", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    async with async_session_factory() as db:
        failed_log = await db.scalar(
            select(ActivityAuditLog)
            .where(
                ActivityAuditLog.entity_type == "auth",
                ActivityAuditLog.action == "AUTH_LOGIN_FAILED",
            )
            .order_by(ActivityAuditLog.created_at.desc())
            .limit(1)
        )
        assert failed_log is not None
        assert "wrong-password" not in str(failed_log.after_json)
