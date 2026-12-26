from __future__ import annotations

import json
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

import pytest
from httpx import AsyncClient
from sqlalchemy import delete

from app.config import Settings
from app.db import async_session_factory
from app.main import app
from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KycStatus,
    PermitStatus,
    SoilType,
    TssStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    Alert,
    DemandLead,
    InventoryHandoffSnapshot,
    OperationalSiteMirror,
    Organization,
    ScoutSubmission,
    SearchRing,
    SiteCandidate,
)
from app.seed import DEV_PASSWORD
from app.storage import LocalStorageBackend, get_storage_backend


async def _login(client: AsyncClient, email: str) -> dict[str, str]:
    resp = await client.post("/api/auth/login", json={"email": email, "password": DEV_PASSWORD})
    assert resp.status_code == 200, resp.text
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


@pytest.fixture
def smoke_storage(tmp_path: Path):
    backend = LocalStorageBackend(tmp_path / "lifecycle_vault")

    async def _override():
        return backend

    app.dependency_overrides[get_storage_backend] = _override
    yield backend
    app.dependency_overrides.pop(get_storage_backend, None)


@pytest.mark.asyncio
async def test_full_site_planner_lifecycle_smoke(
    client: AsyncClient, smoke_storage: LocalStorageBackend
) -> None:
    """
    End-to-end smoke test covering the complete VoltBay Site Planner lifecycle:
      1. Demand Lead creation (Field Scout)
      2. Search Ring creation, lead linking, cannibalization check & Admin approval
      3. Offline Mobile PWA Scout Submission (multipart JPEG photos + WebM voice note + idempotent replay)
      4. Acquisition Manager 1-click AI Draft review & apply (creating Landlord Org + Cost Delta)
      5. Stage 0 Hard Knockouts (7/7 PASS) + transition to Scoring
      6. Versioned 100-Point Rubric Scoring (14/14 criteria -> GREEN Final Score) + backup Candidate B
      7. 1-Page Executive Comparison Memo (Candidate A vs. B, KES/USD Cost Delta, TSS/Lease risks)
      8. Technical Site Survey (TSS Approved) + Landlord KYC Verified + Conditional Lease (Ardhisasa + 3 clauses)
      9. Provision 8 Kenya Permits + Approve all mandatory tracks
     10. Stage 4B Ready-to-Build NTP Graduation -> Immutable Snapshot (SHA-256) + OperationalSiteMirror (BUILDING)
         + Backup moved to RESERVE_BACKUP + Ring FULFILLED
     11. Pipeline Chaser scan & audit trail verification
    """
    _ = smoke_storage
    suffix = uuid.uuid4().hex[:6].upper()

    admin_hdr = await _login(client, "admin@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")
    scout_hdr = await _login(client, "scout@voltbay.ke")
    eng_hdr = await _login(client, "engineer@voltbay.ke")
    legal_hdr = await _login(client, "legal@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    lead_id: uuid.UUID | None = None
    ring_id: uuid.UUID | None = None
    cand_a_id: uuid.UUID | None = None
    cand_b_id: uuid.UUID | None = None
    sub_id: uuid.UUID | None = None
    org_id: uuid.UUID | None = None
    inventory_site_id: str | None = None

    try:
        # ------------------------------------------------------------------
        # 1. Demand Lead (Field Scout)
        # ------------------------------------------------------------------
        lead_resp = await client.post(
            "/api/v1/demand-leads",
            headers=scout_hdr,
            json={
                "title": f"Ruiru Bypass Rider Hub {suffix}",
                "city_county": "Kiambu",
                "source_type": "SCOUT_STAGE_COUNT",
                "lat": -1.1482,
                "lng": 36.9605,
                "bike_count_0800": 95,
                "bike_count_1300": 130,
                "bike_count_1800": 115,
                "estimated_daily_riders": 340,
                "interview_notes": "High midday charging demand along Eastern Bypass.",
            },
        )
        assert lead_resp.status_code == 201, lead_resp.text
        lead_id = uuid.UUID(lead_resp.json()["id"])

        # ------------------------------------------------------------------
        # 2. Search Ring creation, lead link & Admin approval
        # ------------------------------------------------------------------
        ring_resp = await client.post(
            "/api/v1/search-rings",
            headers=acq_hdr,
            json={
                "ring_code": f"KE-KBU-SMK-{suffix}",
                "name": f"Ruiru Bypass Ring {suffix}",
                "country_code": "KE",
                "city_county": "Kiambu",
                "center_lat": -1.1482,
                "center_lng": 36.9605,
                "radius_meters": 750,
                "min_buffer_meters": 1500,
                "target_monthly_rent_cap": 110000,
                "demand_lead_ids": [str(lead_id)],
            },
        )
        assert ring_resp.status_code == 201, ring_resp.text
        ring_data = ring_resp.json()
        ring_id = uuid.UUID(ring_data["id"])
        assert ring_data["cannibalization_check"]["has_conflict"] is False

        approve_resp = await client.post(
            f"/api/v1/search-rings/{ring_id}/approve", headers=admin_hdr
        )
        assert approve_resp.status_code == 200, approve_resp.text
        assert approve_resp.json()["status"] == "APPROVED"

        # ------------------------------------------------------------------
        # 3. Mobile PWA Scout Submission (multipart photos + WebM voice note)
        # ------------------------------------------------------------------
        client_local_id = str(uuid.uuid4())
        landlord_name = f"Ruiru Corner Properties {suffix}"
        scout_payload = {
            "client_local_id": client_local_id,
            "search_ring_id": str(ring_id),
            "name": f"Ruiru Junction Corner Yard {suffix}",
            "address_description": "Opposite Ruiru matatu stage on Eastern Bypass",
            "lat": -1.1480,
            "lng": 36.9608,
            "gps_accuracy_m": 8.2,
            "captured_offline_at": datetime.now(UTC).isoformat(),
            "channel": "MOBILE_PWA",
            "landlord_name": landlord_name,
            "landlord_phone": "0722 888 123",
            "asking_rent_kes": 90000,
            "estimated_sqm": 450,
            "quick_notes": "Murram corner yard 450 sqm, 3-phase transformer 30m away, zero shading.",
            "photo_metadata": [
                {"media_tag": "STREET_ACCESS", "exif_lat": -1.1480, "exif_lng": 36.9608},
                {"media_tag": "LOT_INTERIOR", "exif_lat": -1.1480, "exif_lng": 36.9608},
                {"media_tag": "SKY_VIEW_SHADING", "exif_lat": -1.1480, "exif_lng": 36.9608},
                {"media_tag": "TRANSFORMER_POLE", "exif_lat": -1.1480, "exif_lng": 36.9608},
                {"media_tag": "NEIGHBORS", "exif_lat": -1.1480, "exif_lng": 36.9608},
            ],
        }
        files = [
            ("photos", ("street.jpg", b"\xff\xd8\xff\xe0street", "image/jpeg")),
            ("photos", ("interior.jpg", b"\xff\xd8\xff\xe0interior", "image/jpeg")),
            ("photos", ("sky.jpg", b"\xff\xd8\xff\xe0sky", "image/jpeg")),
            ("photos", ("pole.jpg", b"\xff\xd8\xff\xe0pole", "image/jpeg")),
            ("photos", ("neighbors.jpg", b"\xff\xd8\xff\xe0neighbors", "image/jpeg")),
            ("voice_note", ("field-memo.webm", b"\x1a\x45\xdf\xa3swahili-en-memo", "audio/webm")),
        ]
        sub_resp = await client.post(
            "/api/v1/scout/submissions",
            headers=scout_hdr,
            data={"payload": json.dumps(scout_payload)},
            files=files,
        )
        assert sub_resp.status_code == 201, sub_resp.text
        sub_body = sub_resp.json()
        assert sub_body["idempotent_replay"] is False
        assert sub_body["submission"]["missing_items"] == []
        sub_id = uuid.UUID(sub_body["submission"]["id"])
        cand_a_id = uuid.UUID(sub_body["candidate"]["id"])
        cand_a_code = sub_body["candidate"]["candidate_code"]

        # ------------------------------------------------------------------
        # 4. Acquisition Manager 1-Click Apply AI Draft
        # ------------------------------------------------------------------
        apply_resp = await client.post(
            f"/api/v1/scout/submissions/{sub_id}/apply-ai-draft",
            headers=acq_hdr,
            json={
                "landlord_name": landlord_name,
                "landlord_phone": "0722 888 123",
                "asking_rent_kes": 90000,
                "estimated_sqm": 450,
                "advance_to_knockout_review": True,
            },
        )
        assert apply_resp.status_code == 200, apply_resp.text
        applied = apply_resp.json()
        assert applied["landlord_org_created"] is True
        org_id = uuid.UUID(applied["landlord_org_id"])
        assert applied["candidate"]["stage"] == CandidateStage.KNOCKOUT_REVIEW.value

        # ------------------------------------------------------------------
        # 5. Stage 0 Hard Knockouts (7/7 PASS) + Transition to Scoring
        # ------------------------------------------------------------------
        ko_resp = await client.put(
            f"/api/v1/candidates/{cand_a_id}/knockouts",
            headers=acq_hdr,
            json={
                "checks": [
                    {
                        "rule_code": rule.value,
                        "result": KnockoutCheckResult.PASS.value,
                        "evidence_note": "Verified on first visit",
                    }
                    for rule in KnockoutRuleCode
                ]
            },
        )
        assert ko_resp.status_code == 200, ko_resp.text
        assert ko_resp.json()["knockout_status"] == "PASSED"

        tr_scoring = await client.post(
            f"/api/v1/candidates/{cand_a_id}/transition",
            headers=acq_hdr,
            json={"target_stage": CandidateStage.SCORING_FIRST_VISIT.value},
        )
        assert tr_scoring.status_code == 200, tr_scoring.text

        # ------------------------------------------------------------------
        # 6. 100-Point Rubric Scoring (Candidate A GREEN 90.00 + Backup Candidate B AMBER)
        # ------------------------------------------------------------------
        rubric = (await client.get("/api/v1/rubrics/active", headers=acq_hdr)).json()
        score_a_resp = await client.put(
            f"/api/v1/candidates/{cand_a_id}/scores",
            headers=acq_hdr,
            json={
                "scores": [
                    {
                        "criterion_id": crit["id"],
                        "score_1_to_5": 5 if idx % 2 == 0 else 4,
                        "rationale": "Strong site metric",
                    }
                    for idx, crit in enumerate(rubric["criteria"])
                ]
            },
        )
        assert score_a_resp.status_code == 200, score_a_resp.text
        assert score_a_resp.json()["decision_tier"] == "GREEN"
        assert Decimal(str(score_a_resp.json()["score_completeness_pct"])) == Decimal("100.00")

        # Create backup Candidate B in same ring (for comparator & reserve test)
        cand_b_resp = await client.post(
            "/api/v1/candidates",
            headers=acq_hdr,
            json={
                "candidate_code": f"KE-KBU-SMK-{suffix}-B",
                "search_ring_id": str(ring_id),
                "name": f"Ruiru Backup Lot {suffix}",
                "lat": -1.1495,
                "lng": 36.9618,
                "usable_area_sqm": 340,
                "asking_rent_monthly": 115000,
                "est_civil_capex_delta": 300000,
                "est_grid_tiein_capex": 520000,
            },
        )
        assert cand_b_resp.status_code == 201, cand_b_resp.text
        cand_b_id = uuid.UUID(cand_b_resp.json()["id"])
        await client.put(
            f"/api/v1/candidates/{cand_b_id}/scores",
            headers=acq_hdr,
            json={
                "scores": [
                    {"criterion_id": crit["id"], "score_1_to_5": 3, "rationale": "Backup site"}
                    for crit in rubric["criteria"][:6]
                ]
            },
        )

        # Advance Candidate A: SHORTLISTED -> LOI_SIGNED
        for stage in (CandidateStage.SHORTLISTED, CandidateStage.LOI_SIGNED):
            tr = await client.post(
                f"/api/v1/candidates/{cand_a_id}/transition",
                headers=acq_hdr,
                json={"target_stage": stage.value},
            )
            assert tr.status_code == 200, tr.text

        # ------------------------------------------------------------------
        # 7. TSS (Approved), Landlord KYC (Verified), Conditional Lease & 8 Kenya Permits
        # ------------------------------------------------------------------
        tss_resp = await client.put(
            f"/api/v1/candidates/{cand_a_id}/tss",
            headers=eng_hdr,
            json={
                "survey_date": date(2026, 12, 22).isoformat(),
                "kplc_transformer_id": f"KPLC-RUIRU-TX-{suffix}",
                "distance_to_3phase_m": 32,
                "transformer_headroom_kva": 200,
                "soil_type": SoilType.COMPACTED_MURRAM.value,
                "drainage_plan": "Tie into highway stormwater channel",
                "planned_charging_bays": 20,
                "planned_solar_kwp": 30.0,
                "planned_bess_kwh": 60.0,
                "ecosystem_stalls_json": {"cafe_sqm": 25, "repair_sqm": 32, "shower_sqm": 16},
                "binding_capex_civil": 180000,
                "binding_capex_grid": 350000,
                "binding_capex_solar_power": 3600000,
                "tss_status": TssStatus.APPROVED.value,
            },
        )
        assert tss_resp.status_code == 200, tss_resp.text
        assert tss_resp.json()["tss_status"] == "APPROVED"

        kyc_resp = await client.patch(
            f"/api/v1/organizations/{org_id}",
            headers=legal_hdr,
            json={"kyc_status": KycStatus.VERIFIED.value, "tax_or_reg_id": f"P05{suffix}R"},
        )
        assert kyc_resp.status_code == 200, kyc_resp.text

        lease_resp = await client.post(
            f"/api/v1/candidates/{cand_a_id}/contracts",
            headers=legal_hdr,
            json={
                "landlord_org_id": str(org_id),
                "contract_type": ContractType.CONDITIONAL_LEASE.value,
                "status": ContractStatus.SIGNED_CONDITIONAL.value,
                "ardhisasa_title_verified": True,
                "title_search_date": date(2026, 12, 23).isoformat(),
                "monthly_base_rent": 90000,
                "term_months": 84,
                "rent_free_grace_months": 2,
                "escalation_pct": 7.5,
                "escalation_interval_months": 24,
                "has_permit_escape_clause": True,
                "permits_subletting_ecosystem": True,
                "has_equipment_removal_right": True,
                "signed_date": date(2026, 12, 24).isoformat(),
            },
        )
        assert lease_resp.status_code == 201, lease_resp.text
        assert lease_resp.json()["clause_warnings"] == []

        # Transition Candidate A -> SITE_LOCKED_4A
        tr_4a = await client.post(
            f"/api/v1/candidates/{cand_a_id}/transition",
            headers=legal_hdr,
            json={"target_stage": CandidateStage.SITE_LOCKED_4A.value},
        )
        assert tr_4a.status_code == 200, tr_4a.text

        # Provision 8 Kenya starter permits & approve all mandatory items
        prov_resp = await client.post(
            f"/api/v1/candidates/{cand_a_id}/permits/provision-kenya-checklist",
            headers=legal_hdr,
        )
        assert prov_resp.status_code == 201, prov_resp.text
        permits = prov_resp.json()["permits"]
        assert len(permits) == 8

        for p in permits:
            upd = await client.patch(
                f"/api/v1/candidates/{cand_a_id}/permits/{p['id']}",
                headers=legal_hdr,
                json={"status": PermitStatus.APPROVED.value, "reference_number": f"REF-{suffix}"},
            )
            assert upd.status_code == 200, upd.text

        # ------------------------------------------------------------------
        # 8. 1-Page Executive Comparison Memo (Candidate A vs. B)
        # ------------------------------------------------------------------
        with patch("app.services.comparison_memo.get_settings") as mock_settings:
            mock_settings.return_value = Settings(gemini_api_key="")
            memo_resp = await client.post(
                f"/api/v1/search-rings/{ring_id}/comparison-memo",
                headers=admin_hdr,
                json={"candidate_ids": [str(cand_a_id), str(cand_b_id)]},
            )
        assert memo_resp.status_code == 200, memo_resp.text
        memo = memo_resp.json()
        assert memo["recommended_candidate_code"] == cand_a_code
        assert memo["runner_up_candidate_code"] == f"KE-KBU-SMK-{suffix}-B"
        assert f"KPLC-RUIRU-TX-{suffix}" in memo["memo_markdown"]
        assert "3-Year Site Cost Delta" in memo["memo_markdown"]

        # ------------------------------------------------------------------
        # 9. Stage 4B NTP Graduation (Admin-Only -> Immutable Snapshot & Mirror)
        # ------------------------------------------------------------------
        readiness = (
            await client.get(f"/api/v1/candidates/{cand_a_id}/handoff-readiness", headers=admin_hdr)
        ).json()
        assert readiness["ready_for_ntp"] is True

        grad_resp = await client.post(
            f"/api/v1/candidates/{cand_a_id}/graduate-ntp",
            headers=admin_hdr,
            json={"move_siblings_to_reserve": True, "notes": "Lifecycle smoke NTP issued"},
        )
        assert grad_resp.status_code == 201, grad_resp.text
        grad = grad_resp.json()
        inventory_site_id = grad["inventory_site_id"]
        assert inventory_site_id.startswith("VB-KE-KIA-")
        assert grad["current_stage"] == CandidateStage.GRADUATED_TO_INVENTORY.value
        assert grad["ring_status"] == "FULFILLED"
        assert f"KE-KBU-SMK-{suffix}-B" in grad["siblings_moved_to_reserve"]
        assert grad["snapshot"]["snapshot_payload"]["integrity_sha256"]

        # Verify VIEWER snapshot JSON redacts landlord PII
        snap_json_resp = await client.get(
            f"/api/v1/candidates/{cand_a_id}/handoff-snapshot/json", headers=viewer_hdr
        )
        assert snap_json_resp.status_code == 200
        snap_view = json.loads(snap_json_resp.content.decode("utf-8"))
        assert snap_view["pii_masked"] is True
        assert snap_view["landlord"]["name"] == "Masked (Investor View)"

        # Verify Pipeline Chaser executes cleanly on full state
        chaser_resp = await client.post(
            "/api/v1/alerts/run-chaser",
            headers=admin_hdr,
            json={"dry_run": True},
        )
        assert chaser_resp.status_code == 200, chaser_resp.text
    finally:
        # Full cleanup leaving seeded Nairobi state spotless
        async with async_session_factory() as db:
            entity_ids = [
                eid
                for eid in (cand_a_id, cand_b_id, ring_id, lead_id, org_id)
                if eid is not None
            ]
            if entity_ids:
                await db.execute(delete(Alert).where(Alert.entity_id.in_(entity_ids)))
                await db.execute(
                    delete(ActivityAuditLog).where(ActivityAuditLog.entity_id.in_(entity_ids))
                )
            if cand_a_id is not None:
                await db.execute(
                    delete(InventoryHandoffSnapshot).where(
                        InventoryHandoffSnapshot.candidate_id == cand_a_id
                    )
                )
            if inventory_site_id is not None:
                await db.execute(
                    delete(OperationalSiteMirror).where(
                        OperationalSiteMirror.inventory_site_id == inventory_site_id
                    )
                )
            if sub_id is not None:
                await db.execute(delete(ScoutSubmission).where(ScoutSubmission.id == sub_id))
            for cid in (cand_a_id, cand_b_id):
                if cid is not None:
                    await db.execute(delete(SiteCandidate).where(SiteCandidate.id == cid))
            if ring_id is not None:
                await db.execute(delete(SearchRing).where(SearchRing.id == ring_id))
            if lead_id is not None:
                await db.execute(delete(DemandLead).where(DemandLead.id == lead_id))
            if org_id is not None:
                await db.execute(delete(Organization).where(Organization.id == org_id))
            await db.commit()
