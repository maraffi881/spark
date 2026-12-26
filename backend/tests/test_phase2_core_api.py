from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.db import async_session_factory
from app.models.enums import (
    ContractStatus,
    ContractType,
    DecisionTier,
    KnockoutCheckResult,
    KnockoutRuleCode,
    PermitCategory,
    PermitStatus,
    TssStatus,
)
from app.models.site_planner import (
    ActivityAuditLog,
    ContractLease,
    DemandLead,
    Organization,
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
    TechnicalSiteSurvey,
)
from app.seed import DEV_PASSWORD, sid
from app.services.scoring import (
    calculate_3yr_cost_delta,
    calculate_normalized_scores,
    compute_36_month_rent,
)


async def _login(client: AsyncClient, email: str) -> dict[str, str]:
    resp = await client.post(
        "/api/auth/login",
        json={"email": email, "password": DEV_PASSWORD},
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def cleanup_registry():
    """Track IDs created during a test and purge them cleanly afterward."""
    registry: dict[str, list[uuid.UUID]] = {
        "candidates": [],
        "rings": [],
        "leads": [],
        "orgs": [],
    }
    yield registry

    async with async_session_factory() as session:
        all_entity_ids = (
            registry["candidates"]
            + registry["rings"]
            + registry["leads"]
            + registry["orgs"]
        )
        if all_entity_ids:
            await session.execute(
                delete(ActivityAuditLog).where(ActivityAuditLog.entity_id.in_(all_entity_ids))
            )
        if registry["candidates"]:
            await session.execute(
                delete(SiteCandidate).where(SiteCandidate.id.in_(registry["candidates"]))
            )
        if registry["rings"]:
            await session.execute(
                delete(SearchRing).where(SearchRing.id.in_(registry["rings"]))
            )
        if registry["leads"]:
            await session.execute(
                delete(DemandLead).where(DemandLead.id.in_(registry["leads"]))
            )
        if registry["orgs"]:
            await session.execute(
                delete(Organization).where(Organization.id.in_(registry["orgs"]))
            )
        await session.commit()


# ---------------------------------------------------------------------------
# 1. Pure Unit Tests: Scoring Math & 3-Year Cost Delta Math
# ---------------------------------------------------------------------------


def test_scoring_math_boundaries_and_normalization() -> None:
    rubric_id = uuid.uuid4()
    weights = {uuid.uuid4(): Decimal(w) for w in (12, 10, 8, 10, 8, 7, 12, 4, 4, 7, 5, 3, 5, 5)}
    ids = list(weights.keys())
    assert sum(weights.values()) == Decimal(100)

    # All-3s = 60.00 -> RED
    res_all3 = calculate_normalized_scores(
        rubric_version_id=rubric_id,
        criteria_weights=weights,
        scores_by_criterion={cid: 3 for cid in ids},
    )
    assert res_all3.score_completeness_pct == Decimal("100.00")
    assert res_all3.provisional_score == Decimal("60.00")
    assert res_all3.final_score == Decimal("60.00")
    assert res_all3.decision_tier == DecisionTier.RED

    # All-5s = 100.00 -> GREEN
    res_all5 = calculate_normalized_scores(
        rubric_version_id=rubric_id,
        criteria_weights=weights,
        scores_by_criterion={cid: 5 for cid in ids},
    )
    assert res_all5.score_completeness_pct == Decimal("100.00")
    assert res_all5.provisional_score == Decimal("100.00")
    assert res_all5.final_score == Decimal("100.00")
    assert res_all5.decision_tier == DecisionTier.GREEN

    # Partial scoring normalization: w=12 scored 5 (12.00) + w=8 scored 3 (4.80) => 16.8 / 20 = 84.00
    res_partial = calculate_normalized_scores(
        rubric_version_id=rubric_id,
        criteria_weights=weights,
        scores_by_criterion={ids[0]: 5, ids[2]: 3},
    )
    assert res_partial.score_completeness_pct == Decimal("20.00")
    assert res_partial.provisional_score == Decimal("84.00")
    assert res_partial.final_score is None
    assert res_partial.decision_tier == DecisionTier.GREEN

    # Unscored
    res_empty = calculate_normalized_scores(
        rubric_version_id=rubric_id,
        criteria_weights=weights,
        scores_by_criterion={},
    )
    assert res_empty.score_completeness_pct == Decimal("0.00")
    assert res_empty.provisional_score is None
    assert res_empty.final_score is None
    assert res_empty.decision_tier == DecisionTier.UNSCORED


def test_3yr_cost_delta_math_with_lease_and_fallback() -> None:
    # Fallback: 36 * asking rent + capex
    fb = calculate_3yr_cost_delta(
        currency_code="KES",
        extra_civil=Decimal(250000),
        grid_tiein=Decimal(420000),
        solar_bess_delta=Decimal(150000),
        asking_rent_monthly=Decimal(100000),
        fx_rate_to_usd=Decimal("129.0000"),
    )
    assert fb.rent_source == "ASKING_RENT"
    assert fb.rent_36m_local == Decimal("3600000.00")
    assert fb.cost_delta_3yr_local == Decimal("4420000.00")
    assert fb.cost_delta_3yr_usd == Decimal("34263.57")

    # Lease draft with 2 months grace + 7.5% escalation every 24 months:
    # Months 1..2: 0
    # Months 3..24 (22 months): 22 * 95,000 = 2,090,000
    # Months 25..36 (12 months): 12 * 95,000 * 1.075 = 1,225,500
    # Total rent = 3,315,500.00
    rent = compute_36_month_rent(
        monthly_base_rent=Decimal(95000),
        rent_free_grace_months=2,
        escalation_pct=Decimal("7.5"),
        escalation_interval_months=24,
    )
    assert rent == Decimal("3315500.00")

    with_lease = calculate_3yr_cost_delta(
        currency_code="KES",
        extra_civil=Decimal(250000),
        grid_tiein=Decimal(420000),
        solar_bess_delta=Decimal(150000),
        asking_rent_monthly=Decimal(100000),
        fx_rate_to_usd=Decimal("129.0000"),
        lease_monthly_rent=Decimal(95000),
        lease_rent_free_grace_months=2,
        lease_escalation_pct=Decimal("7.5"),
        lease_escalation_interval_months=24,
    )
    assert with_lease.rent_source == "LEASE_CONTRACT"
    assert with_lease.rent_36m_local == Decimal("3315500.00")
    assert with_lease.cost_delta_3yr_local == Decimal("4135500.00")
    assert with_lease.cost_delta_3yr_usd == Decimal("32058.14")


# ---------------------------------------------------------------------------
# 2. Domain CRUD, Linking & Map GeoJSON
# ---------------------------------------------------------------------------


async def test_crud_orgs_leads_rings_and_map_geojson(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    admin_hdr = await _login(client, "admin@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    # Create & PATCH organization
    org_resp = await client.post(
        "/api/v1/organizations",
        headers=acq_hdr,
        json={
            "name": "Westlands Test Holdings Ltd",
            "org_type": "LANDLORD_CORPORATE",
            "country_code": "ke",
            "primary_contact_name": "James Mwangi",
            "kyc_status": "PENDING",
        },
    )
    assert org_resp.status_code == 201, org_resp.text
    org_id = uuid.UUID(org_resp.json()["id"])
    cleanup_registry["orgs"].append(org_id)
    assert org_resp.json()["country_code"] == "KE"

    org_patch = await client.patch(
        f"/api/v1/organizations/{org_id}",
        headers=acq_hdr,
        json={"kyc_status": "VERIFIED", "tax_or_reg_id": "P051000999X"},
    )
    assert org_patch.status_code == 200
    assert org_patch.json()["kyc_status"] == "VERIFIED"

    # Create & PATCH demand lead (with point + polygon)
    lead_resp = await client.post(
        "/api/v1/demand-leads",
        headers=acq_hdr,
        json={
            "title": "Westlands Stage Test Cluster",
            "city_county": "Nairobi",
            "source_type": "SCOUT_STAGE_COUNT",
            "source_org_id": str(org_id),
            "lat": -1.2640,
            "lng": 36.8030,
            "bike_count_0800": 55,
            "bike_count_1300": 80,
            "estimated_daily_riders": 190,
        },
    )
    assert lead_resp.status_code == 201, lead_resp.text
    lead_id = uuid.UUID(lead_resp.json()["id"])
    cleanup_registry["leads"].append(lead_id)
    assert lead_resp.json()["status"] == "NEW"

    lead_patch = await client.patch(
        f"/api/v1/demand-leads/{lead_id}",
        headers=acq_hdr,
        json={"status": "VALIDATED", "estimated_daily_riders": 210},
    )
    assert lead_patch.status_code == 200
    assert lead_patch.json()["estimated_daily_riders"] == 210

    # Create Search Ring linked to the demand lead (far from existing rings/sites -> no conflict)
    ring_code = f"KE-NBO-T{uuid.uuid4().hex[:4].upper()}"
    ring_resp = await client.post(
        "/api/v1/search-rings",
        headers=acq_hdr,
        json={
            "ring_code": ring_code,
            "name": "Westlands Test Ring",
            "city_county": "Nairobi",
            "center_lat": -1.2640,
            "center_lng": 36.8030,
            "radius_meters": 700,
            "min_buffer_meters": 1500,
            "demand_lead_ids": [str(lead_id)],
        },
    )
    assert ring_resp.status_code == 201, ring_resp.text
    ring_data = ring_resp.json()
    ring_id = uuid.UUID(ring_data["id"])
    cleanup_registry["rings"].append(ring_id)
    assert ring_data["status"] == "PROPOSED"
    assert str(lead_id) in ring_data["demand_lead_ids"]
    assert ring_data["cannibalization_check"]["has_conflict"] is False
    assert ring_data["nearest_live_site_m"] > 4000

    # Linked lead status automatically became ASSIGNED_TO_RING
    lead_get = await client.get(f"/api/v1/demand-leads/{lead_id}", headers=viewer_hdr)
    assert lead_get.status_code == 200
    assert lead_get.json()["status"] == "ASSIGNED_TO_RING"

    # Non-admin cannot approve ring (403)
    acq_approve = await client.patch(
        f"/api/v1/search-rings/{ring_id}",
        headers=acq_hdr,
        json={"status": "APPROVED"},
    )
    assert acq_approve.status_code == 403

    # Admin approves ring -> writes RING_APPROVED audit log
    admin_approve = await client.post(
        f"/api/v1/search-rings/{ring_id}/approve",
        headers=admin_hdr,
    )
    assert admin_approve.status_code == 200
    assert admin_approve.json()["status"] == "APPROVED"
    assert admin_approve.json()["approved_by"] is not None

    audit_resp = await client.get(
        "/api/v1/audit-logs",
        headers=admin_hdr,
        params={"entity_type": "search_ring", "entity_id": str(ring_id), "action": "RING_APPROVED"},
    )
    assert audit_resp.status_code == 200
    assert len(audit_resp.json()) >= 1

    # Map GeoJSON returns all 5 layers by default and respects layer filters
    geo_all = await client.get("/api/v1/map/geojson", headers=viewer_hdr)
    assert geo_all.status_code == 200
    body_all = geo_all.json()
    assert body_all["type"] == "FeatureCollection"
    layers_present = {f["properties"]["layer"] for f in body_all["features"]}
    assert layers_present == {
        "demand_leads",
        "search_rings",
        "active_candidates",
        "graveyard_lots",
        "operational_sites",
    }

    geo_filtered = await client.get(
        "/api/v1/map/geojson",
        headers=viewer_hdr,
        params={"layers": "graveyard_lots,operational_sites"},
    )
    assert geo_filtered.status_code == 200
    filtered_layers = {f["properties"]["layer"] for f in geo_filtered.json()["features"]}
    assert filtered_layers == {"graveyard_lots", "operational_sites"}

    geo_invalid = await client.get(
        "/api/v1/map/geojson", headers=viewer_hdr, params={"layers": "nonexistent_layer"}
    )
    assert geo_invalid.status_code == 422


# ---------------------------------------------------------------------------
# 3. PostGIS Spatial Checks: 50m Graveyard Proximity & Ring Cannibalization
# ---------------------------------------------------------------------------


async def test_postgis_graveyard_proximity_on_create_and_move(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    acq_hdr = await _login(client, "acq@voltbay.ke")
    ring1_id = sid("ring:KE-NBO-R001")

    # 1. Create candidate ~8m from seeded Graveyard lot KE-NBO-R001-D (36.8932, -1.2248)
    code_near = f"KE-NBO-NEAR-{uuid.uuid4().hex[:4].upper()}"
    resp_near = await client.post(
        "/api/v1/candidates",
        headers=acq_hdr,
        json={
            "candidate_code": code_near,
            "search_ring_id": str(ring1_id),
            "name": "Plot Right Next to Ngumba Drain",
            "lat": -1.22485,
            "lng": 36.89325,
        },
    )
    assert resp_near.status_code == 201, resp_near.text
    cand_near = resp_near.json()
    cleanup_registry["candidates"].append(uuid.UUID(cand_near["id"]))
    warnings = cand_near["graveyard_warnings"]
    assert len(warnings) == 1
    assert warnings[0]["candidate_code"] == "KE-NBO-R001-D"
    assert warnings[0]["distance_m"] < 50.0
    assert "SEVERE_FLOOD_RISK" in warnings[0]["graveyard_reason_codes"]
    assert "ROAD_RESERVE" in warnings[0]["graveyard_reason_codes"]

    # 2. Create candidate ~600m away -> no warning
    code_far = f"KE-NBO-FAR-{uuid.uuid4().hex[:4].upper()}"
    resp_far = await client.post(
        "/api/v1/candidates",
        headers=acq_hdr,
        json={
            "candidate_code": code_far,
            "search_ring_id": str(ring1_id),
            "name": "Clean High Ground Lot",
            "lat": -1.2190,
            "lng": 36.8990,
        },
    )
    assert resp_far.status_code == 201
    cand_far = resp_far.json()
    cand_far_id = uuid.UUID(cand_far["id"])
    cleanup_registry["candidates"].append(cand_far_id)
    assert cand_far["graveyard_warnings"] == []

    # 3. Move pin via PATCH to ~15m from graveyard lot -> triggers 50m proximity warning!
    resp_moved = await client.patch(
        f"/api/v1/candidates/{cand_far_id}",
        headers=acq_hdr,
        json={"lat": -1.2249, "lng": 36.89315},
    )
    assert resp_moved.status_code == 200
    moved_warnings = resp_moved.json()["graveyard_warnings"]
    assert len(moved_warnings) == 1
    assert moved_warnings[0]["candidate_code"] == "KE-NBO-R001-D"
    assert moved_warnings[0]["distance_m"] < 50.0


async def test_postgis_search_ring_cannibalization_checks(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    acq_hdr = await _login(client, "acq@voltbay.ke")

    # 1. Ring ~350m from Pilot #1 (VB-KE-NBO-001 at 36.8450, -1.2833) -> op site conflict
    r1_resp = await client.post(
        "/api/v1/search-rings",
        headers=acq_hdr,
        json={
            "ring_code": f"KE-NBO-OP-{uuid.uuid4().hex[:4].upper()}",
            "name": "Too Close To Pilot 1",
            "city_county": "Nairobi",
            "center_lat": -1.2860,
            "center_lng": 36.8460,
            "min_buffer_meters": 1500,
        },
    )
    assert r1_resp.status_code == 201
    r1_data = r1_resp.json()
    cleanup_registry["rings"].append(uuid.UUID(r1_data["id"]))
    cannib1 = r1_data["cannibalization_check"]
    assert cannib1["has_conflict"] is True
    assert any(
        c["inventory_site_id"] == "VB-KE-NBO-001"
        for c in cannib1["operational_site_conflicts"]
    )
    assert r1_data["nearest_live_site_m"] < 500

    # 2. Ring ~400m from APPROVED Ring 1 (KE-NBO-R001 at 36.8980, -1.2215) -> approved ring conflict
    r2_resp = await client.post(
        "/api/v1/search-rings",
        headers=acq_hdr,
        json={
            "ring_code": f"KE-NBO-RG-{uuid.uuid4().hex[:4].upper()}",
            "name": "Overlaps Approved Kasarani Ring",
            "city_county": "Nairobi",
            "center_lat": -1.2245,
            "center_lng": 36.8990,
            "min_buffer_meters": 1500,
        },
    )
    assert r2_resp.status_code == 201
    r2_data = r2_resp.json()
    cleanup_registry["rings"].append(uuid.UUID(r2_data["id"]))
    cannib2 = r2_data["cannibalization_check"]
    assert cannib2["has_conflict"] is True
    assert any(c["ring_code"] == "KE-NBO-R001" for c in cannib2["approved_ring_conflicts"])

    # 3. Ring ~300m from PROPOSED Ring 2 (KE-NBO-R002 at 36.7435, -1.2845) -> NOT a conflict yet
    r3_resp = await client.post(
        "/api/v1/search-rings",
        headers=acq_hdr,
        json={
            "ring_code": f"KE-NBO-PR-{uuid.uuid4().hex[:4].upper()}",
            "name": "Near Proposed Kawangware Ring",
            "city_county": "Nairobi",
            "center_lat": -1.2865,
            "center_lng": 36.7450,
            "min_buffer_meters": 1500,
        },
    )
    assert r3_resp.status_code == 201
    r3_data = r3_resp.json()
    cleanup_registry["rings"].append(uuid.UUID(r3_data["id"]))
    assert r3_data["cannibalization_check"]["has_conflict"] is False


# ---------------------------------------------------------------------------
# 4. Knockouts, Admin Waiver, Reject & Reopen (Preserving History)
# ---------------------------------------------------------------------------


async def test_knockout_blocking_admin_waiver_and_graveyard_reopen(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    admin_hdr = await _login(client, "admin@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")
    ring1_id = sid("ring:KE-NBO-R001")
    ring2_id = sid("ring:KE-NBO-R002")

    create_resp = await client.post(
        "/api/v1/candidates",
        headers=acq_hdr,
        json={
            "candidate_code": f"KE-NBO-KO-{uuid.uuid4().hex[:4].upper()}",
            "search_ring_id": str(ring1_id),
            "name": "Knockout Test Plot",
            "lat": -1.2180,
            "lng": 36.9020,
        },
    )
    assert create_resp.status_code == 201
    cand_id = uuid.UUID(create_resp.json()["id"])
    cleanup_registry["candidates"].append(cand_id)

    # Advance DRAFT_INTAKE -> KNOCKOUT_REVIEW
    tr1 = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=acq_hdr,
        json={"target_stage": "KNOCKOUT_REVIEW"},
    )
    assert tr1.status_code == 200

    # Pass 6 rules, FAIL 1 rule (PERMANENT_SHADING_25PCT)
    checks_payload = [
        {
            "rule_code": rule.value,
            "result": (
                KnockoutCheckResult.FAIL.value
                if rule == KnockoutRuleCode.PERMANENT_SHADING_25PCT
                else KnockoutCheckResult.PASS.value
            ),
            "evidence_note": (
                "Adjacent 4-story building shades east horizon until 10:30am."
                if rule == KnockoutRuleCode.PERMANENT_SHADING_25PCT
                else "Verified OK."
            ),
        }
        for rule in KnockoutRuleCode
    ]
    ko_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/knockouts",
        headers=acq_hdr,
        json={"checks": checks_payload},
    )
    assert ko_resp.status_code == 200
    assert ko_resp.json()["knockout_status"] == "FAILED"

    # Advancing past KNOCKOUT_REVIEW must be blocked (409)
    blocked = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=acq_hdr,
        json={"target_stage": "SCORING_FIRST_VISIT"},
    )
    assert blocked.status_code == 409
    assert "PERMANENT_SHADING_25PCT" in str(blocked.json()["detail"])

    # Non-admin cannot apply WAIVED_BY_ADMIN (403)
    acq_waive = await client.put(
        f"/api/v1/candidates/{cand_id}/knockouts/PERMANENT_SHADING_25PCT",
        headers=acq_hdr,
        json={"result": "WAIVED_BY_ADMIN", "evidence_note": "Trying to waive as manager"},
    )
    assert acq_waive.status_code == 403

    # Admin cannot apply WAIVED_BY_ADMIN without mandatory rationale (422)
    admin_waive_empty = await client.put(
        f"/api/v1/candidates/{cand_id}/knockouts/PERMANENT_SHADING_25PCT",
        headers=admin_hdr,
        json={"result": "WAIVED_BY_ADMIN", "evidence_note": "   "},
    )
    assert admin_waive_empty.status_code == 422

    # Admin applies WAIVED_BY_ADMIN with rationale -> PASSED + unblocks transition
    admin_waive = await client.put(
        f"/api/v1/candidates/{cand_id}/knockouts/PERMANENT_SHADING_25PCT",
        headers=admin_hdr,
        json={
            "result": "WAIVED_BY_ADMIN",
            "evidence_note": "Elevated 4.5m canopy design clears shading; approved by CTO.",
        },
    )
    assert admin_waive.status_code == 200
    assert admin_waive.json()["knockout_status"] == "PASSED"

    unblocked = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=acq_hdr,
        json={"target_stage": "SCORING_FIRST_VISIT"},
    )
    assert unblocked.status_code == 200
    assert unblocked.json()["current_stage"] == "SCORING_FIRST_VISIT"

    # Reject requires structured reason codes + notes
    bad_reject = await client.post(
        f"/api/v1/candidates/{cand_id}/reject",
        headers=acq_hdr,
        json={"graveyard_reason_codes": [], "graveyard_notes": "Too pricey"},
    )
    assert bad_reject.status_code == 422

    ok_reject = await client.post(
        f"/api/v1/candidates/{cand_id}/reject",
        headers=acq_hdr,
        json={
            "graveyard_reason_codes": ["RENT_TOO_HIGH", "TRANSFORMER_OVERLOADED"],
            "graveyard_notes": "Landlord demanded 220k KES/mo and KPLC TX is at 98% load.",
        },
    )
    assert ok_reject.status_code == 200
    assert ok_reject.json()["stage"] == "REJECTED_GRAVEYARD"
    assert ok_reject.json()["graveyard_reason_codes"] == [
        "RENT_TOO_HIGH",
        "TRANSFORMER_OVERLOADED",
    ]
    assert len(ok_reject.json()["rejection_history"]) == 1

    # Reopen into a new search ring while preserving rejection history
    reopen_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/reopen",
        headers=acq_hdr,
        json={
            "reopen_notes": "KPLC upgraded nearby transformer & landlord dropped asking rent to 90k.",
            "target_search_ring_id": str(ring2_id),
            "target_stage": "KNOCKOUT_REVIEW",
        },
    )
    assert reopen_resp.status_code == 200
    reopened = reopen_resp.json()
    assert reopened["stage"] == "KNOCKOUT_REVIEW"
    assert reopened["search_ring_id"] == str(ring2_id)
    assert len(reopened["rejection_history"]) == 1
    assert reopened["rejection_history"][0]["reason_codes"] == [
        "RENT_TOO_HIGH",
        "TRANSFORMER_OVERLOADED",
    ]
    assert "reopened_at" in reopened["rejection_history"][0]


# ---------------------------------------------------------------------------
# 5. Scoring API, Cost Delta API, Full Stage-Gate Machine & RBAC
# ---------------------------------------------------------------------------


async def test_scoring_cost_delta_and_full_stage_gate_lifecycle(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    admin_hdr = await _login(client, "admin@voltbay.ke")
    acq_hdr = await _login(client, "acq@voltbay.ke")
    eng_hdr = await _login(client, "engineer@voltbay.ke")
    legal_hdr = await _login(client, "legal@voltbay.ke")
    scout_hdr = await _login(client, "scout@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    # 1. Fetch active rubric
    rubric_resp = await client.get("/api/v1/rubrics/active", headers=viewer_hdr)
    assert rubric_resp.status_code == 200
    rubric = rubric_resp.json()
    assert rubric["version_label"] == "v1.0-kenya"
    assert Decimal(str(rubric["total_weight"])) == Decimal("100.00")
    assert len(rubric["criteria"]) == 14

    # 2. Create verified landlord org + candidate
    org_resp = await client.post(
        "/api/v1/organizations",
        headers=legal_hdr,
        json={
            "name": "Kilimani Solar Host Ltd",
            "org_type": "LANDLORD_CORPORATE",
            "kyc_status": "VERIFIED",
        },
    )
    assert org_resp.status_code == 201
    org_id = uuid.UUID(org_resp.json()["id"])
    cleanup_registry["orgs"].append(org_id)

    ring1_id = sid("ring:KE-NBO-R001")
    cand_resp = await client.post(
        "/api/v1/candidates",
        headers=scout_hdr,
        json={
            "candidate_code": f"KE-NBO-LC-{uuid.uuid4().hex[:4].upper()}",
            "search_ring_id": str(ring1_id),
            "name": "Lifecycle Full Gate Test Lot",
            "lat": -1.2175,
            "lng": 36.9010,
            "landlord_org_id": str(org_id),
            "usable_area_sqm": 450,
            "asking_rent_monthly": 100000,
            "est_civil_capex_delta": 250000,
            "est_grid_tiein_capex": 420000,
            "est_solar_bess_delta": 150000,
            "fx_rate_to_usd": 129.0,
        },
    )
    assert cand_resp.status_code == 201, cand_resp.text
    cand = cand_resp.json()
    cand_id = uuid.UUID(cand["id"])
    cleanup_registry["candidates"].append(cand_id)

    # Verify fallback 3-Year Cost Delta (36 * 100k + 820k = 4,420,000 KES)
    assert Decimal(str(cand["cost_delta_3yr_local"])) == Decimal("4420000.00")
    assert Decimal(str(cand["cost_delta_3yr_usd"])) == Decimal("34263.57")
    assert cand["cost_delta_breakdown"]["rent_source"] == "ASKING_RENT"

    # RBAC checks: VIEWER and FIELD_SCOUT cannot score or update knockouts
    assert (
        await client.put(
            f"/api/v1/candidates/{cand_id}/scores",
            headers=viewer_hdr,
            json={"scores": [{"criterion_code": "PROXIMITY_RIDER_HUBS", "score_1_to_5": 5}]},
        )
    ).status_code == 403
    assert (
        await client.put(
            f"/api/v1/candidates/{cand_id}/scores",
            headers=scout_hdr,
            json={"scores": [{"criterion_code": "PROXIMITY_RIDER_HUBS", "score_1_to_5": 5}]},
        )
    ).status_code == 403

    # Advance DRAFT_INTAKE -> KNOCKOUT_REVIEW -> pass all 7 knockouts -> SCORING_FIRST_VISIT
    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=acq_hdr,
            json={"target_stage": "KNOCKOUT_REVIEW"},
        )
    ).status_code == 200

    assert (
        await client.put(
            f"/api/v1/candidates/{cand_id}/knockouts",
            headers=acq_hdr,
            json={
                "checks": [
                    {"rule_code": r.value, "result": "PASS", "evidence_note": "OK"}
                    for r in KnockoutRuleCode
                ]
            },
        )
    ).status_code == 200

    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=acq_hdr,
            json={"target_stage": "SCORING_FIRST_VISIT"},
        )
    ).status_code == 200

    # Test 1: Partial provisional normalization (2 criteria -> 20% weight -> provisional 84.00, final None)
    partial_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/scores",
        headers=acq_hdr,
        json={
            "scores": [
                {"criterion_code": "PROXIMITY_RIDER_HUBS", "score_1_to_5": 5, "rationale": "At stage"},
                {"criterion_code": "LAYOUT_CIRCULATION", "score_1_to_5": 3, "rationale": "Decent"},
            ]
        },
    )
    assert partial_resp.status_code == 200, partial_resp.text
    p_data = partial_resp.json()
    assert Decimal(str(p_data["score_completeness_pct"])) == Decimal("20.00")
    assert Decimal(str(p_data["provisional_score"])) == Decimal("84.00")
    assert p_data["final_score"] is None
    assert p_data["decision_tier"] == "GREEN"

    # Can shortlist with partial GREEN score -> SHORTLISTED
    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=acq_hdr,
            json={"target_stage": "SHORTLISTED"},
        )
    ).status_code == 200

    # Cannot advance SHORTLISTED -> LOI_SIGNED while incomplete (20% < 100%)
    loi_blocked_incomplete = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=acq_hdr,
        json={"target_stage": "LOI_SIGNED"},
    )
    assert loi_blocked_incomplete.status_code == 409

    # Test 2: All-3s = 60.00 RED (complete, but RED -> blocked from LOI_SIGNED!)
    all3_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/scores",
        headers=eng_hdr,
        json={
            "scores": [
                {"criterion_id": c["id"], "score_1_to_5": 3} for c in rubric["criteria"]
            ]
        },
    )
    assert all3_resp.status_code == 200
    all3 = all3_resp.json()
    assert Decimal(str(all3["score_completeness_pct"])) == Decimal("100.00")
    assert Decimal(str(all3["provisional_score"])) == Decimal("60.00")
    assert Decimal(str(all3["final_score"])) == Decimal("60.00")
    assert all3["decision_tier"] == "RED"

    loi_blocked_red = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=acq_hdr,
        json={"target_stage": "LOI_SIGNED"},
    )
    assert loi_blocked_red.status_code == 409

    # Test 3: All-5s = 100.00 GREEN -> unblocks LOI_SIGNED
    all5_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/scores",
        headers=eng_hdr,
        json={
            "scores": [
                {"criterion_id": c["id"], "score_1_to_5": 5} for c in rubric["criteria"]
            ]
        },
    )
    assert all5_resp.status_code == 200
    all5 = all5_resp.json()
    assert Decimal(str(all5["score_completeness_pct"])) == Decimal("100.00")
    assert Decimal(str(all5["provisional_score"])) == Decimal("100.00")
    assert Decimal(str(all5["final_score"])) == Decimal("100.00")
    assert all5["decision_tier"] == "GREEN"

    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=acq_hdr,
            json={"target_stage": "LOI_SIGNED"},
        )
    ).status_code == 200

    # LOI_SIGNED -> SITE_LOCKED_4A blocked without TSS + verified Conditional Lease
    lock_blocked = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=legal_hdr,
        json={"target_stage": "SITE_LOCKED_4A"},
    )
    assert lock_blocked.status_code == 409
    assert len(lock_blocked.json()["detail"]["gate_failures"]) >= 2

    # Insert approved TSS + signed Conditional Lease (2m grace + 7.5%/24m escalation) + pending permit
    async with async_session_factory() as session:
        session.add(
            TechnicalSiteSurvey(
                candidate_id=cand_id,
                engineer_id=sid("user:eng"),
                survey_date=date(2026, 12, 20),
                tss_status=TssStatus.APPROVED,
            )
        )
        session.add(
            ContractLease(
                candidate_id=cand_id,
                landlord_org_id=org_id,
                contract_type=ContractType.CONDITIONAL_LEASE,
                status=ContractStatus.SIGNED_CONDITIONAL,
                ardhisasa_title_verified=True,
                monthly_base_rent=Decimal("95000.00"),
                rent_free_grace_months=2,
                escalation_pct=Decimal("7.50"),
                escalation_interval_months=24,
                has_permit_escape_clause=True,
                permits_subletting_ecosystem=True,
                has_equipment_removal_right=True,
            )
        )
        permit = PermitUtilityTask(
            candidate_id=cand_id,
            category=PermitCategory.DSO_GRID_INTERCONNECTION,
            authority_name="KPLC",
            status=PermitStatus.SUBMITTED,
            is_mandatory_for_ntp=True,
        )
        session.add(permit)
        await session.commit()
        permit_id = permit.id

    # Verify 3-Year Cost Delta recalculation now incorporates Lease draft grace + escalation!
    cost_resp = await client.post(
        f"/api/v1/candidates/{cand_id}/cost-delta/recalculate",
        headers=acq_hdr,
    )
    assert cost_resp.status_code == 200
    cost_data = cost_resp.json()
    assert cost_data["rent_source"] == "LEASE_CONTRACT"
    assert Decimal(str(cost_data["rent_36m_local"])) == Decimal("3315500.00")
    assert Decimal(str(cost_data["cost_delta_3yr_local"])) == Decimal("4135500.00")
    assert Decimal(str(cost_data["cost_delta_3yr_usd"])) == Decimal("32058.14")

    # Legal advances LOI_SIGNED -> SITE_LOCKED_4A
    lock_ok = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=legal_hdr,
        json={"target_stage": "SITE_LOCKED_4A"},
    )
    assert lock_ok.status_code == 200
    assert lock_ok.json()["current_stage"] == "SITE_LOCKED_4A"

    # SITE_LOCKED_4A -> RTB_NTP_4B: non-admin blocked (403)
    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=acq_hdr,
            json={"target_stage": "RTB_NTP_4B"},
        )
    ).status_code == 403

    # SITE_LOCKED_4A -> RTB_NTP_4B: admin blocked while mandatory permit is SUBMITTED (409)
    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=admin_hdr,
            json={"target_stage": "RTB_NTP_4B"},
        )
    ).status_code == 409

    # Approve mandatory permit -> Admin issues RTB_NTP_4B
    async with async_session_factory() as session:
        p_row = await session.get(PermitUtilityTask, permit_id)
        assert p_row is not None
        p_row.status = PermitStatus.APPROVED
        await session.commit()

    rtb_ok = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=admin_hdr,
        json={"target_stage": "RTB_NTP_4B", "notes": "NTP approved by leadership"},
    )
    assert rtb_ok.status_code == 200
    assert rtb_ok.json()["current_stage"] == "RTB_NTP_4B"

    # RTB_NTP_4B -> GRADUATED_TO_INVENTORY blocked without inventory_site_id
    assert (
        await client.post(
            f"/api/v1/candidates/{cand_id}/transition",
            headers=admin_hdr,
            json={"target_stage": "GRADUATED_TO_INVENTORY"},
        )
    ).status_code == 409

    # Graduating with inventory_site_id succeeds!
    grad_ok = await client.post(
        f"/api/v1/candidates/{cand_id}/transition",
        headers=admin_hdr,
        json={
            "target_stage": "GRADUATED_TO_INVENTORY",
            "inventory_site_id": "VB-KE-NBO-TEST-099",
        },
    )
    assert grad_ok.status_code == 200
    assert grad_ok.json()["current_stage"] == "GRADUATED_TO_INVENTORY"
    assert grad_ok.json()["inventory_site_id"] == "VB-KE-NBO-TEST-099"

    # Verify immutable activity_audit_log recorded every transition, knockout & score change
    async with async_session_factory() as session:
        actions = (
            await session.execute(
                select(ActivityAuditLog.action).where(
                    ActivityAuditLog.entity_id == cand_id
                )
            )
        ).scalars().all()
    assert "CANDIDATE_CREATED" in actions
    assert "KNOCKOUT_UPDATED" in actions
    assert actions.count("SCORES_UPDATED") == 3
    assert actions.count("STAGE_TRANSITION") == 7


async def test_rbac_matrix_and_amber_tier_and_ring_lead_linking(
    client: AsyncClient, cleanup_registry: dict[str, list[uuid.UUID]]
) -> None:
    acq_hdr = await _login(client, "acq@voltbay.ke")
    scout_hdr = await _login(client, "scout@voltbay.ke")
    viewer_hdr = await _login(client, "investor@voltbay.ke")

    ring1_id = sid("ring:KE-NBO-R001")
    cand_a_id = sid("candidate:KE-NBO-R001-A")

    # VIEWER can read all GET endpoints but gets 403 on every mutation endpoint
    assert (await client.get("/api/v1/organizations", headers=viewer_hdr)).status_code == 200
    assert (await client.get("/api/v1/demand-leads", headers=viewer_hdr)).status_code == 200
    assert (await client.get("/api/v1/search-rings", headers=viewer_hdr)).status_code == 200
    assert (await client.get("/api/v1/candidates", headers=viewer_hdr)).status_code == 200
    assert (
        await client.get(f"/api/v1/candidates/{cand_a_id}/cost-delta", headers=viewer_hdr)
    ).status_code == 200

    assert (
        await client.post(
            "/api/v1/organizations",
            headers=viewer_hdr,
            json={"name": "Blocked Org", "org_type": "LANDLORD_INDIVIDUAL"},
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/demand-leads",
            headers=viewer_hdr,
            json={"title": "Blocked Lead", "city_county": "Nairobi", "source_type": "TRIP_ANCHOR"},
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/search-rings",
            headers=viewer_hdr,
            json={
                "ring_code": "BLOCKED-RING",
                "name": "Blocked",
                "city_county": "Nairobi",
                "center_lat": -1.25,
                "center_lng": 36.85,
            },
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/candidates",
            headers=viewer_hdr,
            json={
                "candidate_code": "BLOCKED-CAND",
                "search_ring_id": str(ring1_id),
                "name": "Blocked",
                "lat": -1.25,
                "lng": 36.85,
            },
        )
    ).status_code == 403

    # FIELD_SCOUT can create demand lead, but cannot create/approve rings or reject candidates
    lead_resp = await client.post(
        "/api/v1/demand-leads",
        headers=scout_hdr,
        json={
            "title": "Scout Field Lead",
            "city_county": "Nairobi",
            "source_type": "SCOUT_STAGE_COUNT",
            "lat": -1.301,
            "lng": 36.821,
        },
    )
    assert lead_resp.status_code == 201
    lead_id = uuid.UUID(lead_resp.json()["id"])
    cleanup_registry["leads"].append(lead_id)

    assert (
        await client.post(
            "/api/v1/search-rings",
            headers=scout_hdr,
            json={
                "ring_code": "SCOUT-BLOCKED",
                "name": "Blocked",
                "city_county": "Nairobi",
                "center_lat": -1.301,
                "center_lng": 36.821,
            },
        )
    ).status_code == 403

    # Acquisition Manager creates ring, links lead via POST /leads, unlinks via DELETE /leads/{id}
    ring_resp = await client.post(
        "/api/v1/search-rings",
        headers=acq_hdr,
        json={
            "ring_code": f"KE-NBO-LK-{uuid.uuid4().hex[:4].upper()}",
            "name": "Link Test Ring",
            "city_county": "Nairobi",
            "center_lat": -1.310,
            "center_lng": 36.810,
        },
    )
    assert ring_resp.status_code == 201
    ring_id = uuid.UUID(ring_resp.json()["id"])
    cleanup_registry["rings"].append(ring_id)

    link_resp = await client.post(
        f"/api/v1/search-rings/{ring_id}/leads",
        headers=acq_hdr,
        json={"demand_lead_ids": [str(lead_id)]},
    )
    assert link_resp.status_code == 200
    assert str(lead_id) in link_resp.json()["demand_lead_ids"]

    unlink_resp = await client.delete(
        f"/api/v1/search-rings/{ring_id}/leads/{lead_id}",
        headers=acq_hdr,
    )
    assert unlink_resp.status_code == 200
    assert str(lead_id) not in unlink_resp.json()["demand_lead_ids"]

    # Verify AMBER tier (65.00 - 79.99) via API scoring
    cand_resp = await client.post(
        "/api/v1/candidates",
        headers=acq_hdr,
        json={
            "candidate_code": f"KE-NBO-AMB-{uuid.uuid4().hex[:4].upper()}",
            "search_ring_id": str(ring_id),
            "name": "Amber Tier Test Lot",
            "lat": -1.311,
            "lng": 36.811,
        },
    )
    assert cand_resp.status_code == 201
    cand_id = uuid.UUID(cand_resp.json()["id"])
    cleanup_registry["candidates"].append(cand_id)

    # PROXIMITY_RIDER_HUBS (12) = 4 (9.6), INGRESS_EGRESS_VISIBILITY (10) = 3 (6.0)
    # Sum = 15.6 / 22 => provisional = 70.91 -> AMBER
    amber_resp = await client.put(
        f"/api/v1/candidates/{cand_id}/scores",
        headers=acq_hdr,
        json={
            "scores": [
                {"criterion_code": "PROXIMITY_RIDER_HUBS", "score_1_to_5": 4},
                {"criterion_code": "INGRESS_EGRESS_VISIBILITY", "score_1_to_5": 3},
            ]
        },
    )
    assert amber_resp.status_code == 200
    assert Decimal(str(amber_resp.json()["provisional_score"])) == Decimal("70.91")
    assert amber_resp.json()["final_score"] is None
    assert amber_resp.json()["decision_tier"] == "AMBER"
