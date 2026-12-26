from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from unittest.mock import MagicMock, patch

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.config import Settings
from app.db import async_session_factory
from app.models.enums import (
    AlertSeverity,
    AlertStatus,
    AlertType,
    CandidateStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    KnockoutStatus,
    KycStatus,
    OrganizationType,
    PermitCategory,
    PermitStatus,
    SearchRingStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    Alert,
    ContractLease,
    Organization,
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
)
from app.services.chaser import run_pipeline_chaser
from app.services.comparison_memo import generate_executive_comparison_memo
from app.services.spatial import wkt_point


async def _login(client: AsyncClient, email: str, password: str = "voltbay-dev-pass") -> str:
    resp = await client.post("/api/auth/login", json={"email": email, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_comparison_memo_template_fallback_and_viewer_pii_masking(client: AsyncClient):
    admin_token = await _login(client, "admin@voltbay.ke")
    viewer_token = await _login(client, "investor@voltbay.ke")

    rings_resp = await client.get("/api/v1/search-rings", headers=_headers(admin_token))
    assert rings_resp.status_code == 200
    ring_001 = next(r for r in rings_resp.json() if r["ring_code"] == "KE-NBO-R001")

    cands_resp = await client.get(
        f"/api/v1/candidates?search_ring_id={ring_001['id']}&include_graveyard=true",
        headers=_headers(admin_token),
    )
    assert cands_resp.status_code == 200
    cands = cands_resp.json()
    cand_a = next(c for c in cands if c["candidate_code"] == "KE-NBO-R001-A")
    cand_b = next(c for c in cands if c["candidate_code"] == "KE-NBO-R001-B")

    # 1. Admin generates memo comparing Candidate A & B (fallback template when key unset)
    with patch("app.services.comparison_memo.get_settings") as mock_settings:
        mock_settings.return_value = Settings(gemini_api_key="")
        memo_resp = await client.post(
            f"/api/v1/search-rings/{ring_001['id']}/comparison-memo",
            headers=_headers(admin_token),
            json={"candidate_ids": [cand_a["id"], cand_b["id"]]},
        )
    assert memo_resp.status_code == 200, memo_resp.text
    memo = memo_resp.json()
    assert memo["provider"] == "template_fallback"
    assert memo["recommended_candidate_code"] == "KE-NBO-R001-A"
    assert memo["runner_up_candidate_code"] == "KE-NBO-R001-B"
    assert memo["pii_masked"] is False
    assert len(memo["candidates"]) == 2
    assert "Executive Recommendation" in memo["memo_markdown"]
    assert "3-Year Site Cost Delta" in memo["memo_markdown"]
    assert "KES" in memo["memo_markdown"]
    assert "$" in memo["memo_markdown"]
    assert "KPLC" in memo["memo_markdown"]

    # Check audit log recorded
    audit_resp = await client.get(
        f"/api/v1/audit-logs?entity_type=search_ring&entity_id={ring_001['id']}&limit=10",
        headers=_headers(admin_token),
    )
    assert audit_resp.status_code == 200
    assert any(row["action"] == "COMPARISON_MEMO_GENERATED" for row in audit_resp.json())

    # 2. Viewer gets PII-masked memo
    with patch("app.services.comparison_memo.get_settings") as mock_settings:
        mock_settings.return_value = Settings(gemini_api_key="")
        viewer_memo_resp = await client.post(
            f"/api/v1/search-rings/{ring_001['id']}/comparison-memo",
            headers=_headers(viewer_token),
            json={"candidate_ids": [cand_a["id"], cand_b["id"]]},
        )
    assert viewer_memo_resp.status_code == 200
    v_memo = viewer_memo_resp.json()
    assert v_memo["pii_masked"] is True
    for c in v_memo["candidates"]:
        if c["landlord_name"] is not None:
            assert c["landlord_name"] == "REDACTED (Investor View)"

    # 3. Validation error when < 2 candidates provided
    bad_resp = await client.post(
        f"/api/v1/search-rings/{ring_001['id']}/comparison-memo",
        headers=_headers(admin_token),
        json={"candidate_ids": [cand_a["id"]]},
    )
    assert bad_resp.status_code == 422


@pytest.mark.asyncio
async def test_comparison_memo_gemini_mock_and_error_fallback():
    async with async_session_factory() as db:
        ring = await db.scalar(
            select(SearchRing).where(SearchRing.ring_code == "KE-NBO-R001")
        )
        assert ring is not None

        def _success_handler(request: httpx.Request) -> httpx.Response:
            payload = json.loads(request.content.decode("utf-8"))
            assert "contents" in payload
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "text": "# Mock Gemini Memo\n\n**Advance KE-NBO-R001-A** over KE-NBO-R001-B."
                                    }
                                ]
                            }
                        }
                    ]
                },
            )

        async with httpx.AsyncClient(transport=httpx.MockTransport(_success_handler)) as mock_http:
            res = await generate_executive_comparison_memo(
                db,
                ring,
                settings=Settings(gemini_api_key="test-key-123", gemini_model="gemini-2.5-flash"),
                http_client=mock_http,
            )
        assert res.provider == "gemini"
        assert res.model == "gemini-2.5-flash"
        assert res.fallback_reason is None
        assert "Mock Gemini Memo" in res.memo_markdown

        def _error_handler(_request: httpx.Request) -> httpx.Response:
            return httpx.Response(503, json={"error": "Service unavailable"})

        async with httpx.AsyncClient(transport=httpx.MockTransport(_error_handler)) as err_http:
            fallback_res = await generate_executive_comparison_memo(
                db,
                ring,
                settings=Settings(gemini_api_key="test-key-123", gemini_model="gemini-2.5-flash"),
                http_client=err_http,
            )
        assert fallback_res.provider == "template_fallback"
        assert fallback_res.fallback_reason is not None
        assert "Executive Recommendation" in fallback_res.memo_markdown


@pytest.mark.asyncio
async def test_pipeline_chaser_all_four_rules_dedup_autoresolve_and_smtp(client: AsyncClient):
    suffix = uuid.uuid4().hex[:6].upper()
    now = datetime.now(UTC)
    today = now.date()

    # Create isolated test fixtures covering all 4 alert rules
    async with async_session_factory() as db:
        ring = SearchRing(
            ring_code=f"TST-CH-{suffix}",
            name=f"Chaser Test Ring {suffix}",
            country_code="KE",
            city_county="Nairobi",
            center_point=wkt_point(36.90, -1.22),
            radius_meters=750,
            status=SearchRingStatus.SCOUTING,
            approved_at=now - timedelta(days=25),  # > 21 days in SCOUTING
        )
        db.add(ring)
        await db.flush()

        org = Organization(
            name=f"Unverified Landlord {suffix}",
            org_type=OrganizationType.LANDLORD_INDIVIDUAL,
            country_code="KE",
            kyc_status=KycStatus.PENDING,
        )
        db.add(org)
        await db.flush()

        # Candidate 1: Stalled > 14d AND in Stage 4A missing Ardhisasa + KYC
        cand_4a = SiteCandidate(
            candidate_code=f"TST-4A-{suffix}",
            search_ring_id=ring.id,
            name=f"Stage 4A Gap Lot {suffix}",
            location_point=wkt_point(36.901, -1.221),
            landlord_org_id=org.id,
            stage=CandidateStage.SITE_LOCKED_4A,
            knockout_status=KnockoutStatus.PASSED,
            decision_tier=DecisionTier.GREEN,
            final_score=Decimal("82.00"),
            score_completeness_pct=Decimal("100.00"),
            created_at=now - timedelta(days=20),
            updated_at=now - timedelta(days=20),
        )
        db.add(cand_4a)
        await db.flush()

        # Explicit old stage transition audit log
        db.add(
            ActivityAuditLog(
                entity_type="site_candidate",
                entity_id=cand_4a.id,
                action="STAGE_TRANSITION",
                created_at=now - timedelta(days=18),
            )
        )

        contract = ContractLease(
            candidate_id=cand_4a.id,
            landlord_org_id=org.id,
            contract_type=ContractType.CONDITIONAL_LEASE,
            status=ContractStatus.SIGNED_CONDITIONAL,
            ardhisasa_title_verified=False,
        )
        db.add(contract)

        # KPLC quote expiring in 5 days
        kplc_permit = PermitUtilityTask(
            candidate_id=cand_4a.id,
            category=PermitCategory.DSO_GRID_INTERCONNECTION,
            authority_name="KPLC",
            reference_number=f"KPLC-Q-{suffix}",
            status=PermitStatus.QUOTED_AWAITING_PAYMENT,
            is_mandatory_for_ntp=True,
            due_or_expiry_date=today + timedelta(days=5),
        )
        db.add(kplc_permit)
        await db.commit()

        ring_id = ring.id
        cand_id = cand_4a.id
        org_id = org.id
        contract_id = contract.id
        permit_id = kplc_permit.id

    try:
        # 1. Run chaser via service with unconfigured SMTP (expects skipped_unconfigured)
        async with async_session_factory() as db:
            run1 = await run_pipeline_chaser(
                db,
                send_email=True,
                now=now,
                settings=Settings(smtp_host="", alert_digest_recipients=""),
            )
        assert run1.email_status == "skipped_unconfigured"
        assert run1.digest_text is not None
        assert run1.created_count >= 4

        types_for_our_fixtures = {
            a.alert_type
            for a in run1.alerts
            if a.entity_id in {cand_id, permit_id, ring_id}
        }
        assert types_for_our_fixtures == {
            AlertType.CANDIDATE_STALLED,
            AlertType.MISSING_TITLE_OR_KYC_4A,
            AlertType.PERMIT_OR_QUOTE_EXPIRING,
            AlertType.RING_SCOUTING_LOW_CANDIDATES,
        }

        stalled_alert = next(
            a
            for a in run1.alerts
            if a.entity_id == cand_id and a.alert_type == AlertType.CANDIDATE_STALLED
        )
        dd_alert = next(
            a
            for a in run1.alerts
            if a.entity_id == cand_id and a.alert_type == AlertType.MISSING_TITLE_OR_KYC_4A
        )
        assert dd_alert.severity == AlertSeverity.CRITICAL

        permit_alert = next(a for a in run1.alerts if a.entity_id == permit_id)
        assert permit_alert.severity == AlertSeverity.CRITICAL
        assert "KPLC Quote" in permit_alert.title

        # 2. Re-run chaser → strictly deduped (0 new duplicates for our entities)
        async with async_session_factory() as db:
            with patch("app.services.chaser.smtplib.SMTP") as mock_smtp:
                smtp_instance = MagicMock()
                mock_smtp.return_value.__enter__.return_value = smtp_instance
                run2 = await run_pipeline_chaser(
                    db,
                    send_email=True,
                    now=now,
                    settings=Settings(
                        smtp_host="smtp.example.com",
                        smtp_port=587,
                        smtp_from_email="alerts@voltbay.ke",
                        alert_digest_recipients="lead@voltbay.ke,ops@voltbay.ke",
                        smtp_use_tls=True,
                    ),
                )
        assert run2.created_count == 0
        assert run2.updated_count >= 4
        assert run2.email_status == "sent"
        assert smtp_instance.send_message.call_count == 1

        # 3. API RBAC & ack/resolve endpoints
        viewer_token = await _login(client, "investor@voltbay.ke")
        scout_token = await _login(client, "scout@voltbay.ke")
        admin_token = await _login(client, "admin@voltbay.ke")

        assert (
            await client.post("/api/v1/alerts/run-chaser", headers=_headers(viewer_token))
        ).status_code == 403
        assert (
            await client.post("/api/v1/alerts/run-chaser", headers=_headers(scout_token))
        ).status_code == 403
        assert (
            await client.post(
                f"/api/v1/alerts/{stalled_alert.id}/acknowledge",
                headers=_headers(viewer_token),
            )
        ).status_code == 403

        summary_resp = await client.get("/api/v1/alerts/summary", headers=_headers(admin_token))
        assert summary_resp.status_code == 200
        assert summary_resp.json()["open_count"] >= 4

        ack_resp = await client.post(
            f"/api/v1/alerts/{stalled_alert.id}/acknowledge",
            headers=_headers(admin_token),
        )
        assert ack_resp.status_code == 200
        assert ack_resp.json()["status"] == "ACKNOWLEDGED"

        # 4. Fix the Stage 4A gap + approve permit → next run auto-resolves both alerts!
        async with async_session_factory() as db:
            db_org = await db.get(Organization, org_id)
            db_contract = await db.get(ContractLease, contract_id)
            db_permit = await db.get(PermitUtilityTask, permit_id)
            assert db_org and db_contract and db_permit
            db_org.kyc_status = KycStatus.VERIFIED
            db_contract.ardhisasa_title_verified = True
            db_permit.status = PermitStatus.APPROVED
            await db.commit()

            run3 = await run_pipeline_chaser(db, now=now)
        assert run3.resolved_count >= 2

        async with async_session_factory() as db:
            refreshed_dd = await db.get(Alert, dd_alert.id)
            refreshed_permit = await db.get(Alert, permit_alert.id)
            assert refreshed_dd and refreshed_dd.status == AlertStatus.RESOLVED
            assert refreshed_permit and refreshed_permit.status == AlertStatus.RESOLVED
    finally:
        # Clean up synthetic test records
        async with async_session_factory() as db:
            await db.execute(
                delete(Alert).where(Alert.entity_id.in_([cand_id, permit_id, ring_id]))
            )
            await db.execute(
                delete(ActivityAuditLog).where(
                    ActivityAuditLog.entity_type == "site_candidate",
                    ActivityAuditLog.entity_id == cand_id,
                )
            )
            await db.execute(delete(PermitUtilityTask).where(PermitUtilityTask.id == permit_id))
            await db.execute(delete(ContractLease).where(ContractLease.id == contract_id))
            await db.execute(delete(SiteCandidate).where(SiteCandidate.id == cand_id))
            await db.execute(delete(Organization).where(Organization.id == org_id))
            await db.execute(delete(SearchRing).where(SearchRing.id == ring_id))
            await db.commit()
