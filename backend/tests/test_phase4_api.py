from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.db import async_session_factory
from app.main import app
from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    KnockoutCheckResult,
    KnockoutRuleCode,
    MediaTag,
    OperationalSiteStatus,
    PermitCategory,
    PermitStatus,
    SearchRingStatus,
    SoilType,
    TssStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    InventoryHandoffSnapshot,
    OperationalSiteMirror,
    Organization,
    SearchRing,
    SiteCandidate,
)
from app.seed import DEV_PASSWORD
from app.storage import LocalStorageBackend, get_storage_backend


async def _login(client: AsyncClient, email: str) -> dict[str, str]:
    resp = await client.post(
        "/api/auth/login",
        json={"email": email, "password": DEV_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture
def tmp_storage(tmp_path: Path):
    backend = LocalStorageBackend(tmp_path / "vault")

    async def _override():
        return backend

    app.dependency_overrides[get_storage_backend] = _override
    yield backend
    app.dependency_overrides.pop(get_storage_backend, None)


@pytest.fixture
async def phase4_env(client: AsyncClient, tmp_storage: LocalStorageBackend):
    """Create isolated ring + winning candidate + sibling candidate + landlord org, cleaned up after."""
    admin_hdr = await _login(client, "admin@voltbay.ke")
    suffix = uuid.uuid4().hex[:6].upper()

    org_resp = await client.post(
        "/api/v1/organizations",
        headers=admin_hdr,
        json={
            "name": f"Phase4 Test Landlord {suffix}",
            "org_type": "LANDLORD_CORPORATE",
            "country_code": "KE",
            "primary_contact_name": "Jane Doe",
            "tax_or_reg_id": f"P05{suffix}K",
            "kyc_status": "VERIFIED",
        },
    )
    assert org_resp.status_code == 201, org_resp.text
    org_id = uuid.UUID(org_resp.json()["id"])

    ring_resp = await client.post(
        "/api/v1/search-rings",
        headers=admin_hdr,
        json={
            "ring_code": f"KE-NBO-T{suffix}",
            "name": f"Phase 4 Test Ring {suffix}",
            "country_code": "KE",
            "city_county": "Nairobi",
            "center_lat": -1.3000,
            "center_lng": 36.9300,
            "radius_meters": 600,
            "min_buffer_meters": 1500,
            "target_monthly_rent_cap": 110000,
        },
    )
    assert ring_resp.status_code == 201, ring_resp.text
    ring_id = uuid.UUID(ring_resp.json()["id"])

    approve_resp = await client.post(
        f"/api/v1/search-rings/{ring_id}/approve",
        headers=admin_hdr,
    )
    assert approve_resp.status_code == 200, approve_resp.text

    cand_resp = await client.post(
        "/api/v1/candidates",
        headers=admin_hdr,
        json={
            "candidate_code": f"KE-NBO-T{suffix}-A",
            "search_ring_id": str(ring_id),
            "name": f"Winner Plot {suffix}",
            "lat": -1.3001,
            "lng": 36.9302,
            "landlord_org_id": str(org_id),
            "usable_area_sqm": 450,
            "asking_rent_monthly": 100000,
            "est_civil_capex_delta": 100000,
            "est_grid_tiein_capex": 200000,
            "fx_rate_to_usd": 129,
        },
    )
    assert cand_resp.status_code == 201, cand_resp.text
    cand_id = uuid.UUID(cand_resp.json()["id"])

    sib_resp = await client.post(
        "/api/v1/candidates",
        headers=admin_hdr,
        json={
            "candidate_code": f"KE-NBO-T{suffix}-B",
            "search_ring_id": str(ring_id),
            "name": f"Backup Plot {suffix}",
            "lat": -1.3012,
            "lng": 36.9310,
            "usable_area_sqm": 360,
            "asking_rent_monthly": 115000,
        },
    )
    assert sib_resp.status_code == 201, sib_resp.text
    sib_id = uuid.UUID(sib_resp.json()["id"])

    created_mirror_ids: list[str] = []

    yield {
        "admin_hdr": admin_hdr,
        "org_id": org_id,
        "ring_id": ring_id,
        "cand_id": cand_id,
        "cand_code": f"KE-NBO-T{suffix}-A",
        "sib_id": sib_id,
        "sib_code": f"KE-NBO-T{suffix}-B",
        "created_mirror_ids": created_mirror_ids,
    }

    async with async_session_factory() as session:
        snaps = (
            await session.execute(
                select(InventoryHandoffSnapshot).where(
                    InventoryHandoffSnapshot.candidate_id.in_([cand_id, sib_id])
                )
            )
        ).scalars().all()
        mirror_ids = list({*created_mirror_ids, *(s.inventory_site_id for s in snaps)})
        if snaps:
            await session.execute(
                delete(InventoryHandoffSnapshot).where(
                    InventoryHandoffSnapshot.candidate_id.in_([cand_id, sib_id])
                )
            )
        if mirror_ids:
            await session.execute(
                delete(OperationalSiteMirror).where(
                    OperationalSiteMirror.inventory_site_id.in_(mirror_ids)
                )
            )
        await session.execute(
            delete(ActivityAuditLog).where(
                ActivityAuditLog.entity_id.in_([cand_id, sib_id, ring_id, org_id])
            )
        )
        await session.execute(
            delete(SiteCandidate).where(SiteCandidate.id.in_([cand_id, sib_id]))
        )
        await session.execute(delete(SearchRing).where(SearchRing.id == ring_id))
        await session.execute(delete(Organization).where(Organization.id == org_id))
        await session.commit()


async def _pass_knockouts_and_score_green(client: AsyncClient, headers: dict[str, str], cand_id: uuid.UUID):
    ko_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/knockouts",
        headers=headers,
        json={
            "checks": [
                {
                    "rule_code": rule.value,
                    "result": KnockoutCheckResult.PASS.value,
                    "evidence_note": "Verified for Phase 4 test",
                }
                for rule in KnockoutRuleCode
            ]
        },
    )
    assert ko_resp.status_code == 200, ko_resp.text

    rubric = (await client.get("/api/v1/rubrics/active", headers=headers)).json()
    scores_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/scores",
        headers=headers,
        json={
            "scores": [
                {
                    "criterion_id": crit["id"],
                    "score_1_to_5": 4,
                    "rationale": "Strong site",
                }
                for crit in rubric["criteria"]
            ]
        },
    )
    assert scores_resp.status_code == 200, scores_resp.text
    assert Decimal(str(scores_resp.json()["final_score"])) == Decimal("80.00")


async def test_document_vault_upload_stream_validation_and_delete(
    client: AsyncClient, phase4_env: dict
) -> None:
    cand_id = phase4_env["cand_id"]
    legal_hdr = await _login(client, "legal@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    # Unauthenticated download blocked
    unauth = await client.get(f"/api/v1/candidates/{cand_id}/media")
    assert unauth.status_code == 401

    # VIEWER cannot upload
    viewer_upload = await client.post(
        f"/api/v1/candidates/{cand_id}/media",
        headers=viewer_hdr,
        files={"file": ("lease.pdf", b"%PDF-1.4 test", "application/pdf")},
        data={"media_tag": MediaTag.LEASE_PDF.value},
    )
    assert viewer_upload.status_code == 403

    # Reject disallowed MIME type
    bad_mime = await client.post(
        f"/api/v1/candidates/{cand_id}/media",
        headers=legal_hdr,
        files={"file": ("script.exe", b"MZ123", "application/x-msdownload")},
        data={"media_tag": MediaTag.OTHER.value},
    )
    assert bad_mime.status_code == 415

    # Reject empty file
    empty_upload = await client.post(
        f"/api/v1/candidates/{cand_id}/media",
        headers=legal_hdr,
        files={"file": ("empty.pdf", b"", "application/pdf")},
        data={"media_tag": MediaTag.TITLE_DOC.value},
    )
    assert empty_upload.status_code == 400

    # Valid PDF upload with path-traversal filename sanitized
    pdf_bytes = b"%PDF-1.4 voltbay title search certificate"
    up_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/media",
        headers=legal_hdr,
        files={"file": ("../../ardhisasa title.pdf", pdf_bytes, "application/pdf")},
        data={"media_tag": MediaTag.TITLE_DOC.value},
    )
    assert up_resp.status_code == 201, up_resp.text
    media_obj = up_resp.json()
    assert ".." not in media_obj["filename"]
    assert media_obj["media_tag"] == "TITLE_DOC"
    assert media_obj["size_bytes"] == len(pdf_bytes)

    # List filtered by tag
    list_resp = await client.get(
        f"/api/v1/candidates/{cand_id}/media?media_tag=TITLE_DOC",
        headers=viewer_hdr,
    )
    assert list_resp.status_code == 200
    assert len(list_resp.json()) == 1

    # Authenticated streaming download
    dl_resp = await client.get(f"/api/v1/media/{media_obj['id']}", headers=viewer_hdr)
    assert dl_resp.status_code == 200
    assert dl_resp.content == pdf_bytes
    assert dl_resp.headers["content-type"] == "application/pdf"
    assert dl_resp.headers["x-content-type-options"] == "nosniff"

    # Unauthenticated direct download blocked
    dl_unauth = await client.get(f"/api/v1/media/{media_obj['id']}")
    assert dl_unauth.status_code == 401

    # Delete media
    del_resp = await client.delete(f"/api/v1/media/{media_obj['id']}", headers=legal_hdr)
    assert del_resp.status_code == 204
    missing = await client.get(f"/api/v1/media/{media_obj['id']}", headers=legal_hdr)
    assert missing.status_code == 404


async def test_tss_crud_and_cost_delta_refresh(
    client: AsyncClient, phase4_env: dict
) -> None:
    cand_id = phase4_env["cand_id"]
    eng_hdr = await _login(client, "engineer@voltbay.ke")
    legal_hdr = await _login(client, "legal@voltbay.ke")

    # Initially null (200)
    get_empty = await client.get(f"/api/v1/candidates/{cand_id}/tss", headers=eng_hdr)
    assert get_empty.status_code == 200
    assert get_empty.json() is None

    # LEGAL cannot write TSS
    forbid = await client.put(
        f"/api/v1/candidates/{cand_id}/tss",
        headers=legal_hdr,
        json={"tss_status": TssStatus.IN_PROGRESS.value},
    )
    assert forbid.status_code == 403

    # ENGINEER saves TSS with binding civil & grid CapEx (Black Cotton soil)
    put_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/tss",
        headers=eng_hdr,
        json={
            "survey_date": date(2026, 12, 20).isoformat(),
            "kplc_transformer_id": "KPLC-TX-TEST-99",
            "distance_to_3phase_m": 65,
            "transformer_headroom_kva": 150,
            "soil_type": SoilType.BLACK_COTTON.value,
            "drainage_plan": "Deep excavation + murram backfill + culvert tie-in",
            "planned_charging_bays": 20,
            "planned_solar_kwp": 30.0,
            "planned_bess_kwh": 55.0,
            "ecosystem_stalls_json": {
                "cafe_sqm": 25,
                "repair_sqm": 32,
                "shower_sqm": 10,
                "restroom_sqm": 8,
            },
            "binding_capex_civil": 550000,
            "binding_capex_grid": 350000,
            "binding_capex_solar_power": 3600000,
            "tss_status": TssStatus.APPROVED.value,
        },
    )
    assert put_resp.status_code == 200, put_resp.text
    tss_data = put_resp.json()
    assert tss_data["tss_status"] == "APPROVED"
    assert tss_data["approved_at"] is not None
    assert tss_data["soil_type"] == "BLACK_COTTON"
    # 3-Yr Cost Delta = 550,000 + 350,000 + 0 + (100,000 * 36) = 4,500,000 KES
    assert Decimal(str(tss_data["cost_delta_breakdown"]["cost_delta_3yr_local"])) == Decimal(
        "4500000.00"
    )

    cand_after = (await client.get(f"/api/v1/candidates/{cand_id}", headers=eng_hdr)).json()
    assert Decimal(str(cand_after["cost_delta_3yr_local"])) == Decimal("4500000.00")

    del_resp = await client.delete(f"/api/v1/candidates/{cand_id}/tss", headers=eng_hdr)
    assert del_resp.status_code == 204


async def test_contracts_clause_warnings_and_cost_delta_refresh(
    client: AsyncClient, phase4_env: dict
) -> None:
    cand_id = phase4_env["cand_id"]
    legal_hdr = await _login(client, "legal@voltbay.ke")
    eng_hdr = await _login(client, "engineer@voltbay.ke")

    # ENGINEER cannot create contracts
    forbid = await client.post(
        f"/api/v1/candidates/{cand_id}/contracts",
        headers=eng_hdr,
        json={"contract_type": ContractType.LOI.value},
    )
    assert forbid.status_code == 403

    # Create contract with all 3 mandatory risk clauses unchecked -> expect 3 warnings
    create_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/contracts",
        headers=legal_hdr,
        json={
            "contract_type": ContractType.CONDITIONAL_LEASE.value,
            "status": ContractStatus.SIGNED_CONDITIONAL.value,
            "ardhisasa_title_verified": False,
            "monthly_base_rent": 100000,
            "rent_free_grace_months": 3,
            "term_months": 84,
            "has_permit_escape_clause": False,
            "permits_subletting_ecosystem": False,
            "has_equipment_removal_right": False,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    contract = create_resp.json()
    assert set(contract["clause_warnings"]) == {
        "MISSING_PERMIT_ESCAPE_CLAUSE",
        "MISSING_ECOSYSTEM_SUBLETTING",
        "MISSING_EQUIPMENT_REMOVAL_RIGHT",
    }
    # 3-Yr Cost Delta reflects 3 rent-free months: 100k civil + 200k grid + 33 * 100k = 3,600,000
    assert Decimal(str(contract["cost_delta_breakdown"]["cost_delta_3yr_local"])) == Decimal(
        "3600000.00"
    )

    # Patch clauses + Ardhisasa -> warnings cleared
    patch_resp = await client.patch(
        f"/api/v1/candidates/{cand_id}/contracts/{contract['id']}",
        headers=legal_hdr,
        json={
            "ardhisasa_title_verified": True,
            "title_search_date": "2026-12-22",
            "has_permit_escape_clause": True,
            "permits_subletting_ecosystem": True,
            "has_equipment_removal_right": True,
        },
    )
    assert patch_resp.status_code == 200, patch_resp.text
    updated = patch_resp.json()
    assert updated["clause_warnings"] == []
    assert updated["ardhisasa_title_verified"] is True


async def test_permits_kenya_starter_checklist_and_ntp_graduation_gates(
    client: AsyncClient, phase4_env: dict
) -> None:
    cand_id = phase4_env["cand_id"]
    sib_id = phase4_env["sib_id"]
    ring_id = phase4_env["ring_id"]
    admin_hdr = phase4_env["admin_hdr"]
    eng_hdr = await _login(client, "engineer@voltbay.ke")
    legal_hdr = await _login(client, "legal@voltbay.ke")

    # 1. Non-Admin cannot issue NTP graduation
    non_admin_grad = await client.post(
        f"/api/v1/candidates/{cand_id}/graduate-ntp",
        headers=legal_hdr,
        json={},
    )
    assert non_admin_grad.status_code == 403

    # 2. Admin blocked when all gates fail
    blocked = await client.post(
        f"/api/v1/candidates/{cand_id}/graduate-ntp",
        headers=admin_hdr,
        json={},
    )
    assert blocked.status_code == 409
    failures_text = " ".join(blocked.json()["detail"]["gate_failures"])
    assert "TSS" in failures_text
    assert "Lease" in failures_text or "lease" in failures_text
    assert "Ardhisasa" in failures_text
    assert "permit" in failures_text.lower()

    # 3. Complete Knockouts + Rubric Score (80.00 Green)
    await _pass_knockouts_and_score_green(client, admin_hdr, cand_id)

    # 4. Approve TSS
    tss_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/tss",
        headers=eng_hdr,
        json={
            "kplc_transformer_id": "KPLC-TX-GRAD-01",
            "distance_to_3phase_m": 30,
            "transformer_headroom_kva": 220,
            "soil_type": SoilType.COMPACTED_MURRAM.value,
            "planned_charging_bays": 24,
            "planned_solar_kwp": 35.0,
            "planned_bess_kwh": 70.0,
            "binding_capex_civil": 150000,
            "binding_capex_grid": 250000,
            "tss_status": TssStatus.APPROVED.value,
        },
    )
    assert tss_resp.status_code == 200, tss_resp.text

    # 5. Sign Conditional Lease with Ardhisasa Verified
    lease_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/contracts",
        headers=legal_hdr,
        json={
            "contract_type": ContractType.CONDITIONAL_LEASE.value,
            "status": ContractStatus.SIGNED_CONDITIONAL.value,
            "ardhisasa_title_verified": True,
            "title_search_date": "2026-12-20",
            "monthly_base_rent": 95000,
            "rent_free_grace_months": 2,
            "term_months": 84,
            "has_permit_escape_clause": True,
            "permits_subletting_ecosystem": True,
            "has_equipment_removal_right": True,
            "signed_date": "2026-12-21",
        },
    )
    assert lease_resp.status_code == 201, lease_resp.text

    # 6. Provision Kenya Starter Checklist (8 mandatory tracks) — idempotent
    prov1 = await client.post(
        f"/api/v1/candidates/{cand_id}/permits/provision-kenya-checklist",
        headers=legal_hdr,
    )
    assert prov1.status_code == 201, prov1.text
    assert prov1.json()["created_count"] == 8
    prov_cats = {p["category"] for p in prov1.json()["permits"]}
    assert {
        PermitCategory.DSO_GRID_INTERCONNECTION.value,
        PermitCategory.ENERGY_REGULATOR_EPRA.value,
        PermitCategory.ENVIRONMENTAL_NEMA.value,
        PermitCategory.COUNTY_ZONING_CHANGE_OF_USER.value,
        PermitCategory.COUNTY_BUILDING_CANOPY.value,
        PermitCategory.COUNTY_SBP.value,
        PermitCategory.PUBLIC_HEALTH_CAFE_SHOWER.value,
        PermitCategory.FIRE_SAFETY_BATTERY.value,
    }.issubset(prov_cats)

    prov2 = await client.post(
        f"/api/v1/candidates/{cand_id}/permits/provision-kenya-checklist",
        headers=legal_hdr,
    )
    assert prov2.status_code == 201
    assert prov2.json()["created_count"] == 0
    assert prov2.json()["skipped_count"] == 8

    # Still blocked because permits are NOT_STARTED
    blocked_permits = await client.post(
        f"/api/v1/candidates/{cand_id}/graduate-ntp",
        headers=admin_hdr,
        json={},
    )
    assert blocked_permits.status_code == 409
    assert "0/8 mandatory permits approved" in " ".join(
        blocked_permits.json()["detail"]["gate_failures"]
    )

    # Approve all 8 mandatory permits
    for permit in prov1.json()["permits"]:
        upd = await client.patch(
            f"/api/v1/candidates/{cand_id}/permits/{permit['id']}",
            headers=legal_hdr,
            json={
                "status": PermitStatus.APPROVED.value,
                "reference_number": f"REF-{permit['category'][:8]}",
            },
        )
        assert upd.status_code == 200, upd.text
        assert upd.json()["approved_at"] is not None

    # Upload a document to verify it appears in the immutable snapshot manifest
    up = await client.post(
        f"/api/v1/candidates/{cand_id}/media",
        headers=legal_hdr,
        files={"file": ("nema-cert.pdf", b"%PDF-1.4 nema", "application/pdf")},
        data={"media_tag": MediaTag.PERMIT_PDF.value},
    )
    assert up.status_code == 201

    # Check readiness endpoint reports READY
    ready_resp = await client.get(
        f"/api/v1/candidates/{cand_id}/handoff-readiness", headers=admin_hdr
    )
    assert ready_resp.status_code == 200
    assert ready_resp.json()["ready_for_ntp"] is True
    suggested_id = ready_resp.json()["suggested_inventory_site_id"]
    assert suggested_id.startswith("VB-KE-NBO-")

    # 7. Graduate to Inventory (NTP Issued)!
    grad_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/graduate-ntp",
        headers=admin_hdr,
        json={
            "move_siblings_to_reserve": True,
            "notes": "Cleared for EPC mobilization.",
        },
    )
    assert grad_resp.status_code == 201, grad_resp.text
    grad = grad_resp.json()
    inv_id = grad["inventory_site_id"]
    phase4_env["created_mirror_ids"].append(inv_id)

    assert inv_id == suggested_id
    assert grad["current_stage"] == CandidateStage.GRADUATED_TO_INVENTORY.value
    assert grad["ring_status"] == SearchRingStatus.FULFILLED.value
    assert phase4_env["sib_code"] in grad["siblings_moved_to_reserve"]

    payload = grad["snapshot"]["snapshot_payload"]
    assert payload["inventory_site_id"] == inv_id
    assert payload["tss"]["planned_charging_bays"] == 24
    assert payload["lease"]["ardhisasa_title_verified"] is True
    assert len(payload["permits"]) == 8
    assert len(payload["documents"]) == 1
    assert isinstance(payload["integrity_sha256"], str) and len(payload["integrity_sha256"]) == 64

    # Verify sibling moved to RESERVE_BACKUP
    sib_after = (await client.get(f"/api/v1/candidates/{sib_id}", headers=admin_hdr)).json()
    assert sib_after["stage"] == CandidateStage.RESERVE_BACKUP.value

    # Verify OperationalSiteMirror record inserted as BUILDING
    async with async_session_factory() as session:
        mirror = await session.get(OperationalSiteMirror, inv_id)
        assert mirror is not None
        assert mirror.operational_status == OperationalSiteStatus.BUILDING
        assert mirror.charging_bays == 24

    # Verify downloadable JSON endpoint
    json_dl = await client.get(
        f"/api/v1/candidates/{cand_id}/handoff-snapshot/json", headers=admin_hdr
    )
    assert json_dl.status_code == 200
    assert "attachment" in json_dl.headers["content-disposition"]
    assert f"{inv_id}-handoff.json" in json_dl.headers["content-disposition"]

    # 8. Immutability guard: re-graduating returns 409
    re_grad = await client.post(
        f"/api/v1/candidates/{cand_id}/graduate-ntp",
        headers=admin_hdr,
        json={},
    )
    assert re_grad.status_code == 409

    # Verify parent ring is now FULFILLED
    ring_after = (await client.get(f"/api/v1/search-rings/{ring_id}", headers=admin_hdr)).json()
    assert ring_after["status"] == SearchRingStatus.FULFILLED.value
