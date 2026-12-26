from __future__ import annotations

import argparse
import asyncio
import re
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import asyncpg
from sqlalchemy import select, text
from sqlalchemy.engine.url import make_url
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import hash_password
from app.config import get_settings
from app.db import (
    async_session_factory,
    dispose_engines,
    playground_session_factory,
)
from app.storage import clear_playground_storage
from app.models.enums import (
    AuditActorType,
    CandidateStage,
    CollectionStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    DemandLeadStatus,
    DemandSourceType,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    OperationalSiteStatus,
    OrganizationType,
    PermitCategory,
    PermitStatus,
    RubricCategoryCode,
    SearchRingStatus,
    SoilType,
    SubmissionChannel,
    SubmissionReviewStatus,
    TssStatus,
    UserRole,
)
from app.models.site_planner import (
    ActivityAuditLog,
    CandidateScore,
    ContractLease,
    DemandLead,
    KnockoutCheck,
    OperationalSiteMirror,
    Organization,
    PermitUtilityTask,
    RubricCriterion,
    RubricVersion,
    ScoutSubmission,
    SearchRing,
    SearchRingLead,
    SiteCandidate,
    TechnicalSiteSurvey,
    User,
)

SEED_NAMESPACE = uuid.UUID("7f3b5f84-2b4d-4d4a-94c6-1f90f0a4b101")
DEV_PASSWORD = "voltbay-dev-pass"


def sid(name: str) -> uuid.UUID:
    return uuid.uuid5(SEED_NAMESPACE, name)


def wkt_point(lng: float, lat: float) -> str:
    return f"SRID=4326;POINT({lng} {lat})"


RUBRIC_V1_CRITERIA: list[dict] = [
    # A. Rider Demand & Access — 30 Points
    {
        "category": RubricCategoryCode.DEMAND_ACCESS,
        "code": "PROXIMITY_RIDER_HUBS",
        "name": "Proximity to Rider Hubs",
        "weight": Decimal("12.00"),
        "stage": CollectionStage.AUTO_ENRICHED,
        "a1": "Over 500 m from nearest stage, market, or transit hub",
        "a3": "150–500 m from active stages or commercial strip",
        "a5": "Directly adjacent to major boda-boda/tuk-tuk stages, markets, or delivery hubs",
    },
    {
        "category": RubricCategoryCode.DEMAND_ACCESS,
        "code": "INGRESS_EGRESS_VISIBILITY",
        "name": "Ingress, Egress & Visibility",
        "weight": Decimal("10.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Narrow unpaved lane, blind turn, or requires crossing divided highway",
        "a3": "Paved secondary road; moderate visibility; manageable turning",
        "a5": "Corner plot on main feeder road; easy two-way entry for three-wheelers; clear signage line-of-sight",
    },
    {
        "category": RubricCategoryCode.DEMAND_ACCESS,
        "code": "SECURITY_LIGHTING_24_7",
        "name": "24/7 Security & Lighting",
        "weight": Decimal("8.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Isolated after dark; high theft reputation; no perimeter",
        "a3": "Active neighborhood until 9 PM; basic fencing possible",
        "a5": "Well-lit, high evening foot traffic, existing perimeter wall/gate or shared compound security",
    },
    # B. Solar & Physical Footprint — 25 Points
    {
        "category": RubricCategoryCode.SOLAR_FOOTPRINT,
        "code": "SOLAR_HORIZON_SHADING",
        "name": "Solar Horizon & Future Shading",
        "weight": Decimal("10.00"),
        "stage": CollectionStage.AUTO_ENRICHED,
        "a1": "Partial east/west obstruction or vacant adjacent lots zoned for multi-story buildings",
        "a3": "Minor morning/late-afternoon shade; low-rise neighbors",
        "a5": "Unobstructed 360-degree horizon; near-equatorial sun path clear year-round; low future shading risk",
    },
    {
        "category": RubricCategoryCode.SOLAR_FOOTPRINT,
        "code": "LAYOUT_CIRCULATION",
        "name": "Layout & Circulation",
        "weight": Decimal("8.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Awkward narrow strip; 3-wheelers must reverse out into traffic",
        "a3": "250–350 m²; fits bays and partners with tight queuing",
        "a5": "350–500+ m² rectangular lot; drive-through flow; dedicated waiting queue and solar canopy span",
    },
    {
        "category": RubricCategoryCode.SOLAR_FOOTPRINT,
        "code": "GROUND_CIVIL_CONDITIONS",
        "name": "Ground & Civil Conditions",
        "weight": Decimal("7.00"),
        "stage": CollectionStage.TSS,
        "a1": "Heavy slope, rocky outcrop, or deep black cotton soil requiring major excavation",
        "a3": "Minor grading and murram/gravel compaction needed",
        "a5": "Flat, compacted, or already paved surface with natural stormwater runoff",
    },
    # C. Grid & Utility Readiness — 20 Points
    {
        "category": RubricCategoryCode.GRID_UTILITY,
        "code": "THREE_PHASE_TRANSFORMER",
        "name": "3-Phase Power & Transformer",
        "weight": Decimal("12.00"),
        "stage": CollectionStage.TSS,
        "a1": "Over 300 m to 3-phase line, or local transformer is visibly overloaded",
        "a3": "50–300 m tie-in; transformer has moderate headroom",
        "a5": "Existing 3-phase supply on-site (or under 50 m) on a healthy transformer with spare capacity",
    },
    {
        "category": RubricCategoryCode.GRID_UTILITY,
        "code": "GRID_STABILITY",
        "name": "Grid Stability",
        "weight": Decimal("4.00"),
        "stage": CollectionStage.TSS,
        "a1": "Daily multi-hour blackouts or severe voltage brownouts",
        "a3": "2–4 outages per week; standard utility reliability",
        "a5": "Stable urban feeder; minimal extended outages",
    },
    {
        "category": RubricCategoryCode.GRID_UTILITY,
        "code": "WATER_SANITATION",
        "name": "Water & Sanitation",
        "weight": Decimal("4.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "No water line or sewer/septic option (kills Pumzika Zone café and rider dwell comfort)",
        "a3": "Borehole/tanker feasible; space for septic/biogas",
        "a5": "Piped municipal water and drainage on-site (clean Pumzika Zone restrooms/showers drive rider retention)",
    },
    # D. Commercial & Legal Terms — 15 Points
    {
        "category": RubricCategoryCode.COMMERCIAL_LEGAL,
        "code": "RENT_VS_TARGET_ECONOMICS",
        "name": "Rent vs. Target Economics",
        "weight": Decimal("7.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Asking rent exceeds budget ceiling; aggressive annual escalations",
        "a3": "At market rate; standard 5–10% escalation every 2 years",
        "a5": "Below market rate, or revenue-share/stepped rent during the first 6-month ramp-up",
    },
    {
        "category": RubricCategoryCode.COMMERCIAL_LEGAL,
        "code": "LEASE_TENURE_PROTECTION",
        "name": "Lease Tenure & Protection",
        "weight": Decimal("5.00"),
        "stage": CollectionStage.TSS,
        "a1": "Under 3 years or weak termination protection (can't amortize civil/solar CapEx)",
        "a3": "5-year lease with renewal option",
        "a5": "7–10 year lease (or modular skid-friendly terms) with clear exit and equipment-removal rights",
    },
    {
        "category": RubricCategoryCode.COMMERCIAL_LEGAL,
        "code": "PERMITTING_FRICTION",
        "name": "Permitting Friction",
        "weight": Decimal("3.00"),
        "stage": CollectionStage.TSS,
        "a1": "Complex zoning variance or hostile neighborhood association",
        "a3": "Standard municipal + environmental (NEMA) process",
        "a5": "Pre-zoned commercial/mixed-use or host-site partnership (e.g., existing fuel station/supermarket)",
    },
    # E. Ecosystem Partner Viability — 10 Points
    {
        "category": RubricCategoryCode.ECOSYSTEM_PARTNER,
        "code": "CAFE_WALKIN_POTENTIAL",
        "name": "Pumzika Zone Café Walk-In Potential",
        "weight": Decimal("5.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Relies 100% on charging riders; dead between rush hours",
        "a3": "Steady passing pedestrian/commuter traffic",
        "a5": "Strong non-rider lunch/tea traffic (office workers, market vendors, commuters)",
    },
    {
        "category": RubricCategoryCode.ECOSYSTEM_PARTNER,
        "code": "REPAIR_BAY_SUITABILITY",
        "name": "Repair Bay Suitability",
        "weight": Decimal("5.00"),
        "stage": CollectionStage.FIRST_VISIT,
        "a1": "Strict residential noise/grease complaints likely",
        "a3": "Tolerates light e-bike maintenance and tire work",
        "a5": "Commercial/light-industrial feel; easy delivery access for spare parts; zero neighbor friction",
    },
]

assert sum(c["weight"] for c in RUBRIC_V1_CRITERIA) == Decimal("100.00")


OPERATIONAL_TABLES: tuple[str, ...] = (
    "site_planner.alerts",
    "site_planner.activity_audit_log",
    "site_planner.inventory_handoff_snapshots",
    "site_planner.permit_utility_tasks",
    "site_planner.contracts_leases",
    "site_planner.technical_site_surveys",
    "site_planner.candidate_scores",
    "site_planner.knockout_checks",
    "site_planner.site_media",
    "site_planner.scout_submissions",
    "site_planner.site_candidates",
    "site_planner.search_ring_leads",
    "site_planner.search_rings",
    "site_planner.demand_leads",
    "site_planner.operational_sites_mirror",
    "site_planner.organizations",
)

_SAFE_DB_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,62}$")


async def _upsert_by_pk(session: AsyncSession, model_cls, obj_id, defaults: dict):
    existing = await session.get(model_cls, obj_id)
    if existing is not None:
        return existing
    instance = model_cls(**defaults)
    session.add(instance)
    await session.flush()
    return instance


async def truncate_operational_tables(session: AsyncSession) -> None:
    """Clear all operational/sample domain tables while keeping foundational users & rubrics."""
    table_list = ", ".join(OPERATIONAL_TABLES)
    await session.execute(text(f"TRUNCATE TABLE {table_list} RESTART IDENTITY CASCADE"))
    await session.flush()


async def ensure_playground_database_exists() -> str:
    """Create the PostgreSQL playground database (and PostGIS/schema) if it does not exist."""
    settings = get_settings()
    pg_url = make_url(settings.resolved_playground_database_url)
    db_name = pg_url.database or "spark_site_planner_playground"
    if not _SAFE_DB_NAME_RE.match(db_name):
        raise ValueError(f"Unsafe PostgreSQL database name: {db_name!r}")

    conn_kwargs = {
        "user": pg_url.username,
        "password": pg_url.password,
        "host": pg_url.host or "localhost",
        "port": pg_url.port or 5432,
    }
    admin_conn = await asyncpg.connect(database="postgres", **conn_kwargs)
    try:
        exists = await admin_conn.fetchval(
            "SELECT 1 FROM pg_database WHERE datname = $1", db_name
        )
        if not exists:
            await admin_conn.execute(f'CREATE DATABASE "{db_name}"')
    finally:
        await admin_conn.close()

    pg_conn = await asyncpg.connect(database=db_name, **conn_kwargs)
    try:
        await pg_conn.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        await pg_conn.execute("CREATE SCHEMA IF NOT EXISTS site_planner")
    finally:
        await pg_conn.close()

    return db_name


async def seed_foundational_data(
    session: AsyncSession, *, commit: bool = True
) -> tuple[dict[str, User], uuid.UUID, dict[str, RubricCriterion]]:
    """Idempotently seed ONLY foundational records (users + Rubric v1.0-kenya)."""
    pw_hash = hash_password(DEV_PASSWORD)

    # 1. Users (6 roles — shared deterministic UUIDs across Live & Playground for seamless JWTs)
    user_specs = [
        ("admin", "admin@voltbay.ke", "Wanjiku Mwangi", "+254700100001", UserRole.ADMIN),
        ("acq", "acq@voltbay.ke", "Brian Otieno", "+254700100002", UserRole.ACQUISITION_MGR),
        ("scout", "scout@voltbay.ke", "Peter Kamau", "+254700100003", UserRole.FIELD_SCOUT),
        ("eng", "engineer@voltbay.ke", "Faith Chebet", "+254700100004", UserRole.ENGINEER),
        ("legal", "legal@voltbay.ke", "David Njoroge", "+254700100005", UserRole.LEGAL),
        ("viewer", "investor@voltbay.ke", "Elena Lindqvist", "+254700100006", UserRole.VIEWER),
    ]
    users: dict[str, User] = {}
    for key, email, name, phone, role in user_specs:
        uid = sid(f"user:{key}")
        existing_user = await session.get(User, uid)
        if existing_user is not None:
            if existing_user.email.endswith("@spark.ke"):
                conflict = (
                    await session.execute(select(User).where(User.email == email))
                ).scalar_one_or_none()
                if conflict is None:
                    existing_user.email = email
                    existing_user.password_hash = pw_hash
                    await session.flush()
            users[key] = existing_user
        else:
            users[key] = await _upsert_by_pk(
                session,
                User,
                uid,
                {
                    "id": uid,
                    "email": email,
                    "full_name": name,
                    "phone_e164": phone,
                    "role": role,
                    "password_hash": pw_hash,
                    "is_active": True,
                },
            )

    # 2. Rubric v1.0-kenya + 14 criteria
    rubric_id = sid("rubric:v1.0-kenya")
    await _upsert_by_pk(
        session,
        RubricVersion,
        rubric_id,
        {
            "id": rubric_id,
            "version_label": "v1.0-kenya",
            "is_active": True,
            "green_threshold": Decimal("80.00"),
            "amber_threshold": Decimal("65.00"),
        },
    )

    criteria_map: dict[str, RubricCriterion] = {}
    for item in RUBRIC_V1_CRITERIA:
        cid = sid(f"criterion:v1.0-kenya:{item['code']}")
        criteria_map[item["code"]] = await _upsert_by_pk(
            session,
            RubricCriterion,
            cid,
            {
                "id": cid,
                "rubric_version_id": rubric_id,
                "category_code": item["category"],
                "criterion_code": item["code"],
                "display_name": item["name"],
                "weight_points": item["weight"],
                "collection_stage": item["stage"],
                "anchor_1_desc": item["a1"],
                "anchor_3_desc": item["a3"],
                "anchor_5_desc": item["a5"],
            },
        )

    if commit:
        await session.commit()
    return users, rubric_id, criteria_map


async def seed_database(session: AsyncSession) -> dict[str, int]:
    now = datetime.now(UTC)
    users, rubric_id, criteria_map = await seed_foundational_data(session, commit=False)

    # 3. Organizations
    org_specs = [
        (
            "bak",
            "Boda Boda Safety Association of Kenya (BAK) - Nairobi",
            OrganizationType.RIDER_ASSOCIATION,
            "Kevin Mubadi Office",
            "+254711200001",
            "nairobi@bak.or.ke",
            None,
            KycStatus.VERIFIED,
            "National boda-boda rider association partner across 47 counties.",
        ),
        (
            "mwiki_landlord",
            "Kasarani Mwiki Commercial Plots Ltd",
            OrganizationType.LANDLORD_CORPORATE,
            "Samuel Karanja",
            "+254722300010",
            "karanja@mwikicommercial.co.ke",
            "P051442910K",
            KycStatus.VERIFIED,
            "Owns Plot 42 corner yard along Mwiki Road; open to 7-year conditional lease.",
        ),
        (
            "forecourt_partner",
            "Rift Valley Fuel Forecourts Ltd",
            OrganizationType.HOST_SITE_CHAIN,
            "Grace Akinyi",
            "+254722300020",
            "expansion@rvforecourts.co.ke",
            "P051990211Q",
            KycStatus.VERIFIED,
            "Regional fuel station chain exploring EV charging + Pumzika Zone rider café co-location.",
        ),
        (
            "sunton_landlord",
            "Josephine Wambui",
            OrganizationType.LANDLORD_INDIVIDUAL,
            "Josephine Wambui",
            "+254733400030",
            None,
            "A009123456Z",
            KycStatus.PENDING,
            "Individual owner of Sunton Bypass lot.",
        ),
        (
            "kplc",
            "Kenya Power and Lighting Company (KPLC)",
            OrganizationType.UTILITY_DSO,
            "Nairobi North Region Connections",
            "+254703070707",
            "connections@kplc.co.ke",
            None,
            KycStatus.VERIFIED,
            "National Distribution System Operator (DSO).",
        ),
    ]
    orgs: dict[str, Organization] = {}
    for key, name, otype, contact, phone, email, tax, kyc, notes in org_specs:
        oid = sid(f"org:{key}")
        orgs[key] = await _upsert_by_pk(
            session,
            Organization,
            oid,
            {
                "id": oid,
                "name": name,
                "org_type": otype,
                "country_code": "KE",
                "primary_contact_name": contact,
                "primary_phone_e164": phone,
                "primary_email": email,
                "tax_or_reg_id": tax,
                "kyc_status": kyc,
                "notes": notes,
            },
        )

    # 4. Operational Site Mirror — Pilot #1 at Nairobi Vocational School
    legacy_pilot_id = "SPARK-KE-NBO-001"
    pilot_id = "VB-KE-NBO-001"
    legacy_pilot = await session.get(OperationalSiteMirror, legacy_pilot_id)
    if legacy_pilot is not None:
        await session.delete(legacy_pilot)
        await session.flush()

    await _upsert_by_pk(
        session,
        OperationalSiteMirror,
        pilot_id,
        {
            "inventory_site_id": pilot_id,
            "name": "Nairobi Vocational Training Center (Pilot #1)",
            "location_point": wkt_point(36.8450, -1.2833),
            "operational_status": OperationalSiteStatus.LIVE,
            "charging_bays": 12,
            "avg_daily_utilization_pct": Decimal("74.50"),
            "avg_daily_kwh": Decimal("168.40"),
            "last_synced_at": now,
        },
    )

    # 5. Demand Leads (3 Nairobi clusters)
    lead_specs = [
        (
            "kasarani_mwiki",
            "Kasarani Mwiki Junction Boda & Tuk-Tuk Stage",
            DemandSourceType.SCOUT_STAGE_COUNT,
            orgs["bak"].id,
            36.8980,
            -1.2215,
            85,
            110,
            95,
            290,
            "Stage chairman reports frequent dead swap batteries (~20km range) and 40+ riders resting for lunch 12:30-14:30.",
            DemandLeadStatus.ASSIGNED_TO_RING,
        ),
        (
            "kawangware_56",
            "Kawangware Stage 56 — Market & Commuter Cluster",
            DemandSourceType.RIDER_ASSOCIATION,
            orgs["bak"].id,
            36.7435,
            -1.2845,
            64,
            92,
            78,
            220,
            "High midday wait times near market; riders ask for secure battery charging + Pumzika Zone shower & tea lounge.",
            DemandLeadStatus.ASSIGNED_TO_RING,
        ),
        (
            "embakasi_pipeline",
            "Embakasi Pipeline / Outering Delivery Pickup Hub",
            DemandSourceType.TRIP_ANCHOR,
            None,
            36.8935,
            -1.3185,
            70,
            105,
            88,
            260,
            "Heavy e-commerce and food-delivery courier staging between lunch and evening peaks.",
            DemandLeadStatus.VALIDATED,
        ),
    ]
    leads: dict[str, DemandLead] = {}
    for key, title, src, org_id, lng, lat, b8, b13, b18, daily, notes, st in lead_specs:
        lid = sid(f"lead:{key}")
        leads[key] = await _upsert_by_pk(
            session,
            DemandLead,
            lid,
            {
                "id": lid,
                "title": title,
                "country_code": "KE",
                "city_county": "Nairobi",
                "source_type": src,
                "source_org_id": org_id,
                "location_point": wkt_point(lng, lat),
                "bike_count_0800": b8,
                "bike_count_1300": b13,
                "bike_count_1800": b18,
                "estimated_daily_riders": daily,
                "interview_notes": notes,
                "status": st,
                "created_by": users["scout"].id,
            },
        )

    # 6. Search Rings (1 Approved, 1 Proposed)
    ring1_id = sid("ring:KE-NBO-R001")
    ring1 = await _upsert_by_pk(
        session,
        SearchRing,
        ring1_id,
        {
            "id": ring1_id,
            "ring_code": "KE-NBO-R001",
            "name": "Kasarani Mwiki Junction Ring",
            "country_code": "KE",
            "city_county": "Nairobi",
            "center_point": wkt_point(36.8980, -1.2215),
            "radius_meters": 750,
            "status": SearchRingStatus.APPROVED,
            "priority_rank": 1,
            "min_buffer_meters": 1500,
            "nearest_live_site_m": 9040,
            "target_monthly_rent_cap": Decimal("120000.00"),
            "currency_code": "KES",
            "owner_user_id": users["acq"].id,
            "approved_by": users["admin"].id,
            "approved_at": now,
        },
    )

    ring2_id = sid("ring:KE-NBO-R002")
    ring2 = await _upsert_by_pk(
        session,
        SearchRing,
        ring2_id,
        {
            "id": ring2_id,
            "ring_code": "KE-NBO-R002",
            "name": "Kawangware Stage 56 Ring",
            "country_code": "KE",
            "city_county": "Nairobi",
            "center_point": wkt_point(36.7435, -1.2845),
            "radius_meters": 600,
            "status": SearchRingStatus.PROPOSED,
            "priority_rank": 2,
            "min_buffer_meters": 1500,
            "nearest_live_site_m": 11300,
            "target_monthly_rent_cap": Decimal("100000.00"),
            "currency_code": "KES",
            "owner_user_id": users["acq"].id,
        },
    )

    # Link leads to rings
    for r_id, l_id in [(ring1.id, leads["kasarani_mwiki"].id), (ring2.id, leads["kawangware_56"].id)]:
        exists = await session.execute(
            select(SearchRingLead).where(
                SearchRingLead.search_ring_id == r_id,
                SearchRingLead.demand_lead_id == l_id,
            )
        )
        if exists.scalar_one_or_none() is None:
            session.add(SearchRingLead(search_ring_id=r_id, demand_lead_id=l_id))

    # 7. Site Candidates inside Ring 1 (Green finalist, Amber backup, Draft intake, Graveyard lot)
    fx_kes_per_usd = Decimal("129.0000")

    # Candidate A — Green Finalist (Stage 4A Site Locked)
    cand_a_id = sid("candidate:KE-NBO-R001-A")
    cand_a_scores: dict[str, int] = {
        "PROXIMITY_RIDER_HUBS": 5,       # 12.00
        "INGRESS_EGRESS_VISIBILITY": 5,  # 10.00
        "SECURITY_LIGHTING_24_7": 4,     #  6.40
        "SOLAR_HORIZON_SHADING": 4,      #  8.00
        "LAYOUT_CIRCULATION": 5,         #  8.00
        "GROUND_CIVIL_CONDITIONS": 4,    #  5.60
        "THREE_PHASE_TRANSFORMER": 4,    #  9.60
        "GRID_STABILITY": 4,             #  3.20
        "WATER_SANITATION": 5,           #  4.00
        "RENT_VS_TARGET_ECONOMICS": 4,   #  5.60
        "LEASE_TENURE_PROTECTION": 5,    #  5.00
        "PERMITTING_FRICTION": 4,        #  2.40
        "CAFE_WALKIN_POTENTIAL": 4,      #  4.00
        "REPAIR_BAY_SUITABILITY": 5,     #  5.00
    }
    # Total = 88.80 (GREEN)
    cand_a_total = sum(
        (Decimal(s) / Decimal(5)) * criteria_map[code].weight_points
        for code, s in cand_a_scores.items()
    )
    cand_a_3yr_kes = Decimal("250000.00") + Decimal("420000.00") + Decimal("0.00") + (Decimal("95000.00") * 34)
    cand_a_3yr_usd = (cand_a_3yr_kes / fx_kes_per_usd).quantize(Decimal("0.01"))

    cand_a = await _upsert_by_pk(
        session,
        SiteCandidate,
        cand_a_id,
        {
            "id": cand_a_id,
            "candidate_code": "KE-NBO-R001-A",
            "search_ring_id": ring1.id,
            "name": "Mwiki Road Corner Yard (Plot 42)",
            "location_point": wkt_point(36.8992, -1.2208),
            "address_description": "Corner of Kasarani-Mwiki Rd & Clayworks feeder, opposite Equity Agent",
            "parcel_lr_number": "LR/12715/4289",
            "landlord_org_id": orgs["mwiki_landlord"].id,
            "is_host_site_partner": False,
            "usable_area_sqm": Decimal("420.00"),
            "stage": CandidateStage.SITE_LOCKED_4A,
            "knockout_status": KnockoutStatus.PASSED,
            "rubric_version_id": rubric_id,
            "provisional_score": cand_a_total,
            "score_completeness_pct": Decimal("100.00"),
            "final_score": cand_a_total,
            "decision_tier": DecisionTier.GREEN,
            "asking_rent_monthly": Decimal("95000.00"),
            "currency_code": "KES",
            "est_civil_capex_delta": Decimal("250000.00"),
            "est_grid_tiein_capex": Decimal("420000.00"),
            "est_solar_bess_delta": Decimal("0.00"),
            "cost_delta_3yr_local": cand_a_3yr_kes,
            "cost_delta_3yr_usd": cand_a_3yr_usd,
            "fx_rate_to_usd": fx_kes_per_usd,
            "auto_enrichment_json": {
                "pvgis_kwh_m2_yr": 1985,
                "nearby_osm_pois": ["Mwiki Stage", "Kasarani Market", "TotalEnergies Kasarani"],
                "nearest_live_site_m": 9120,
                "graveyard_hits_50m": [],
            },
            "scouted_by": users["scout"].id,
        },
    )

    # All 7 Knockouts PASSED for Candidate A
    for rule in KnockoutRuleCode:
        kid = sid(f"ko:{cand_a.candidate_code}:{rule.value}")
        await _upsert_by_pk(
            session,
            KnockoutCheck,
            kid,
            {
                "id": kid,
                "candidate_id": cand_a.id,
                "rule_code": rule,
                "result": KnockoutCheckResult.PASS,
                "evidence_note": "Verified during First Visit & Legal Due Diligence.",
                "checked_by": users["acq"].id,
            },
        )

    # All 14 Scores for Candidate A
    for code, score_val in cand_a_scores.items():
        crit = criteria_map[code]
        sc_id = sid(f"score:{cand_a.candidate_code}:{code}")
        await _upsert_by_pk(
            session,
            CandidateScore,
            sc_id,
            {
                "id": sc_id,
                "candidate_id": cand_a.id,
                "criterion_id": crit.id,
                "score_1_to_5": score_val,
                "weighted_points": ((Decimal(score_val) / Decimal(5)) * crit.weight_points).quantize(
                    Decimal("0.01")
                ),
                "source_stage": crit.collection_stage,
                "rationale": f"Verified score ({score_val}/5) for {crit.display_name}.",
                "scored_by": users["eng"].id if crit.collection_stage == CollectionStage.TSS else users["acq"].id,
            },
        )

    # TSS for Candidate A
    tss_id = sid(f"tss:{cand_a.candidate_code}")
    await _upsert_by_pk(
        session,
        TechnicalSiteSurvey,
        tss_id,
        {
            "id": tss_id,
            "candidate_id": cand_a.id,
            "engineer_id": users["eng"].id,
            "survey_date": date(2026, 12, 10),
            "kplc_transformer_id": "KPLC-NBO-KAS-TX204",
            "distance_to_3phase_m": 42,
            "transformer_headroom_kva": Decimal("180.00"),
            "soil_type": SoilType.COMPACTED_MURRAM,
            "drainage_plan": "Tie into municipal roadside culvert + 10m3 septic tank behind Pumzika Zone shower block.",
            "planned_charging_bays": 22,
            "planned_solar_kwp": Decimal("32.50"),
            "planned_bess_kwh": Decimal("60.00"),
            "ecosystem_stalls_json": {"cafe_sqm": 28, "repair_sqm": 35, "shower_restroom_sqm": 18},
            "binding_capex_civil": Decimal("250000.00"),
            "binding_capex_grid": Decimal("420000.00"),
            "binding_capex_solar_power": Decimal("3850000.00"),
            "currency_code": "KES",
            "tss_status": TssStatus.APPROVED,
            "approved_by": users["admin"].id,
            "approved_at": now,
        },
    )

    # Conditional Lease for Candidate A
    lease_id = sid(f"lease:{cand_a.candidate_code}")
    await _upsert_by_pk(
        session,
        ContractLease,
        lease_id,
        {
            "id": lease_id,
            "candidate_id": cand_a.id,
            "landlord_org_id": orgs["mwiki_landlord"].id,
            "contract_type": ContractType.CONDITIONAL_LEASE,
            "status": ContractStatus.SIGNED_CONDITIONAL,
            "ardhisasa_title_verified": True,
            "title_search_date": date(2026, 12, 5),
            "monthly_base_rent": Decimal("95000.00"),
            "security_deposit": Decimal("190000.00"),
            "currency_code": "KES",
            "term_months": 84,
            "rent_free_grace_months": 2,
            "escalation_pct": Decimal("7.50"),
            "escalation_interval_months": 24,
            "has_permit_escape_clause": True,
            "permits_subletting_ecosystem": True,
            "has_equipment_removal_right": True,
            "signed_date": date(2026, 12, 12),
            "commencement_date": date(2027, 2, 1),
            "expiry_date": date(2034, 1, 31),
        },
    )

    # Kenya Permits for Candidate A (6 standard tracks)
    permit_specs = [
        (
            PermitCategory.DSO_GRID_INTERCONNECTION,
            "KPLC",
            "KPLC-3PH-2026-8841",
            PermitStatus.QUOTED_AWAITING_PAYMENT,
            Decimal("420000.00"),
            date(2026, 12, 14),
            date(2027, 1, 20),
            "Quote valid 30 days; awaiting finance payment release.",
        ),
        (
            PermitCategory.ENERGY_REGULATOR_EPRA,
            "EPRA",
            "EPRA-EV-2026-119",
            PermitStatus.SUBMITTED,
            Decimal("25000.00"),
            date(2026, 12, 15),
            date(2027, 1, 30),
            None,
        ),
        (
            PermitCategory.ENVIRONMENTAL_NEMA,
            "NEMA",
            "NEMA/SPR/NBO/2026/771",
            PermitStatus.INSPECTION_SCHEDULED,
            Decimal("50000.00"),
            date(2026, 12, 13),
            date(2027, 1, 25),
            "Site inspector booked for Jan 6; verify repair-bay waste oil containment.",
        ),
        (
            PermitCategory.COUNTY_BUILDING_CANOPY,
            "Nairobi City County",
            "NCC-PLN-2026-4402",
            PermitStatus.APPROVED,
            Decimal("45000.00"),
            date(2026, 12, 1),
            None,
            None,
        ),
        (
            PermitCategory.PUBLIC_HEALTH_CAFE_SHOWER,
            "Nairobi City County Public Health",
            "NCC-PH-2026-991",
            PermitStatus.DOCS_PREPARING,
            Decimal("15000.00"),
            None,
            date(2027, 1, 18),
            "Required before opening Pumzika Zone café & rider shower block.",
        ),
        (
            PermitCategory.FIRE_SAFETY_BATTERY,
            "Nairobi City County Fire Dept",
            "NCC-FIRE-2026-508",
            PermitStatus.SUBMITTED,
            Decimal("20000.00"),
            date(2026, 12, 16),
            date(2027, 1, 22),
            "Includes Class D / lithium thermal containment spec.",
        ),
    ]
    for cat, auth_name, ref_no, st, fee, sub_dt, due_dt, blocker in permit_specs:
        pid = sid(f"permit:{cand_a.candidate_code}:{cat.value}")
        await _upsert_by_pk(
            session,
            PermitUtilityTask,
            pid,
            {
                "id": pid,
                "candidate_id": cand_a.id,
                "category": cat,
                "authority_name": auth_name,
                "reference_number": ref_no,
                "status": st,
                "is_mandatory_for_ntp": True,
                "quoted_fee_amount": fee,
                "currency_code": "KES",
                "submitted_at": sub_dt,
                "due_or_expiry_date": due_dt,
                "approved_at": date(2026, 12, 18) if st == PermitStatus.APPROVED else None,
                "owner_user_id": users["legal"].id,
                "blocker_notes": blocker,
            },
        )

    # Candidate B — Amber Backup (Host-Site Fuel Forecourt Annex, Partial First-Visit Scores)
    cand_b_id = sid("candidate:KE-NBO-R001-B")
    cand_b_scores: dict[str, int] = {
        "PROXIMITY_RIDER_HUBS": 4,
        "INGRESS_EGRESS_VISIBILITY": 5,
        "SECURITY_LIGHTING_24_7": 5,
        "SOLAR_HORIZON_SHADING": 3,
        "LAYOUT_CIRCULATION": 3,
        "WATER_SANITATION": 4,
        "RENT_VS_TARGET_ECONOMICS": 3,
        "CAFE_WALKIN_POTENTIAL": 4,
        "REPAIR_BAY_SUITABILITY": 3,
    }
    b_weight_sum = sum(criteria_map[c].weight_points for c in cand_b_scores)
    b_weighted_sum = sum(
        (Decimal(s) / Decimal(5)) * criteria_map[c].weight_points for c, s in cand_b_scores.items()
    )
    b_provisional = ((Decimal("100.00") * b_weighted_sum) / b_weight_sum).quantize(Decimal("0.01"))
    cand_b_3yr_kes = Decimal("120000.00") + Decimal("180000.00") + (Decimal("115000.00") * 36)
    cand_b_3yr_usd = (cand_b_3yr_kes / fx_kes_per_usd).quantize(Decimal("0.01"))

    cand_b = await _upsert_by_pk(
        session,
        SiteCandidate,
        cand_b_id,
        {
            "id": cand_b_id,
            "candidate_code": "KE-NBO-R001-B",
            "search_ring_id": ring1.id,
            "name": "Seasons Rd Fuel Forecourt Annex",
            "location_point": wkt_point(36.8958, -1.2231),
            "address_description": "Adjacent to Rift Valley Fuel Forecourt, Kasarani Seasons Rd",
            "landlord_org_id": orgs["forecourt_partner"].id,
            "is_host_site_partner": True,
            "usable_area_sqm": Decimal("335.00"),
            "stage": CandidateStage.SHORTLISTED,
            "knockout_status": KnockoutStatus.PASSED,
            "rubric_version_id": rubric_id,
            "provisional_score": b_provisional,
            "score_completeness_pct": b_weight_sum,
            "final_score": None,
            "decision_tier": DecisionTier.AMBER,
            "asking_rent_monthly": Decimal("115000.00"),
            "currency_code": "KES",
            "est_civil_capex_delta": Decimal("120000.00"),
            "est_grid_tiein_capex": Decimal("180000.00"),
            "est_solar_bess_delta": Decimal("0.00"),
            "cost_delta_3yr_local": cand_b_3yr_kes,
            "cost_delta_3yr_usd": cand_b_3yr_usd,
            "fx_rate_to_usd": fx_kes_per_usd,
            "scouted_by": users["scout"].id,
        },
    )
    for code, score_val in cand_b_scores.items():
        crit = criteria_map[code]
        sc_id = sid(f"score:{cand_b.candidate_code}:{code}")
        await _upsert_by_pk(
            session,
            CandidateScore,
            sc_id,
            {
                "id": sc_id,
                "candidate_id": cand_b.id,
                "criterion_id": crit.id,
                "score_1_to_5": score_val,
                "weighted_points": ((Decimal(score_val) / Decimal(5)) * crit.weight_points).quantize(
                    Decimal("0.01")
                ),
                "source_stage": crit.collection_stage,
                "rationale": "First visit evaluation.",
                "scored_by": users["acq"].id,
            },
        )

    # Candidate C — Draft Intake (Submitted via Mobile PWA)
    cand_c_id = sid("candidate:KE-NBO-R001-C")
    cand_c = await _upsert_by_pk(
        session,
        SiteCandidate,
        cand_c_id,
        {
            "id": cand_c_id,
            "candidate_code": "KE-NBO-R001-C",
            "search_ring_id": ring1.id,
            "name": "Sunton Bypass Vacant Plot",
            "location_point": wkt_point(36.9015, -1.2194),
            "address_description": "120m off Sunton stage near hardware shops",
            "landlord_org_id": orgs["sunton_landlord"].id,
            "is_host_site_partner": False,
            "usable_area_sqm": Decimal("380.00"),
            "stage": CandidateStage.DRAFT_INTAKE,
            "knockout_status": KnockoutStatus.PENDING,
            "rubric_version_id": rubric_id,
            "score_completeness_pct": Decimal("0.00"),
            "decision_tier": DecisionTier.UNSCORED,
            "asking_rent_monthly": Decimal("85000.00"),
            "currency_code": "KES",
            "scouted_by": users["scout"].id,
        },
    )

    sub_c_id = sid("submission:KE-NBO-R001-C:1")
    await _upsert_by_pk(
        session,
        ScoutSubmission,
        sub_c_id,
        {
            "id": sub_c_id,
            "client_local_id": sid("client-local:KE-NBO-R001-C:1"),
            "candidate_id": cand_c.id,
            "channel": SubmissionChannel.MOBILE_PWA,
            "submitted_by": users["scout"].id,
            "raw_gps_point": wkt_point(36.9015, -1.2194),
            "gps_accuracy_m": Decimal("8.40"),
            "captured_offline_at": now,
            "voice_transcript": "Flat open plot near Sunton hardware, owner Josephine asking 85k KES, 3-phase pole visible across the street.",
            "ai_extracted_payload": {
                "landlord_name": "Josephine Wambui",
                "asking_rent_kes": 85000,
                "estimated_sqm": 380,
                "three_phase_visible": True,
            },
            "missing_items": ["SKY_VIEW_SHADING"],
            "review_status": SubmissionReviewStatus.RAW,
            "synced_at": now,
        },
    )

    # Candidate D — Rejected / Graveyard Layer
    cand_d_id = sid("candidate:KE-NBO-R001-D")
    cand_d = await _upsert_by_pk(
        session,
        SiteCandidate,
        cand_d_id,
        {
            "id": cand_d_id,
            "candidate_code": "KE-NBO-R001-D",
            "search_ring_id": ring1.id,
            "name": "Ngumba Drainage Basin Lot",
            "location_point": wkt_point(36.8932, -1.2248),
            "address_description": "Low-lying plot bordering seasonal Ngumba stormwater drain & road reserve",
            "usable_area_sqm": Decimal("460.00"),
            "stage": CandidateStage.REJECTED_GRAVEYARD,
            "knockout_status": KnockoutStatus.FAILED,
            "graveyard_reason_codes": ["SEVERE_FLOOD_RISK", "ROAD_RESERVE"],
            "graveyard_notes": "Knee-deep stormwater pooling observed after rains; front 6m sits inside KeNHA road reserve.",
            "rejected_at": now,
            "rubric_version_id": rubric_id,
            "score_completeness_pct": Decimal("0.00"),
            "decision_tier": DecisionTier.RED,
            "asking_rent_monthly": Decimal("60000.00"),
            "currency_code": "KES",
            "scouted_by": users["scout"].id,
        },
    )
    for rule, res, note in [
        (KnockoutRuleCode.SEVERE_FLOOD_RISK, KnockoutCheckResult.FAIL, "Low-lying drainage basin."),
        (KnockoutRuleCode.ROAD_RESERVE, KnockoutCheckResult.FAIL, "Encroaches on road reserve."),
    ]:
        kid = sid(f"ko:{cand_d.candidate_code}:{rule.value}")
        await _upsert_by_pk(
            session,
            KnockoutCheck,
            kid,
            {
                "id": kid,
                "candidate_id": cand_d.id,
                "rule_code": rule,
                "result": res,
                "evidence_note": note,
                "checked_by": users["acq"].id,
            },
        )

    # Seed initial Audit Log entry
    audit_id = sid("audit:seed:ring1-approved")
    await _upsert_by_pk(
        session,
        ActivityAuditLog,
        audit_id,
        {
            "id": audit_id,
            "entity_type": "search_ring",
            "entity_id": ring1.id,
            "action": "RING_APPROVED",
            "actor_user_id": users["admin"].id,
            "actor_type": AuditActorType.HUMAN,
            "before_json": {"status": "PROPOSED"},
            "after_json": {"status": "APPROVED"},
        },
    )

    await session.commit()
    return {
        "users": len(users),
        "rubric_criteria": len(criteria_map),
        "organizations": len(orgs),
        "demand_leads": len(leads),
        "search_rings": 2,
        "site_candidates": 4,
    }


async def reset_playground_database(session: AsyncSession) -> dict[str, int]:
    """Reset ONLY the Playground database & isolated media back to the clean Nairobi sample dataset."""
    await truncate_operational_tables(session)
    await clear_playground_storage()
    return await seed_database(session)


async def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap Live & Playground Site Planner databases.")
    parser.add_argument(
        "--mode",
        choices=("all", "live", "playground"),
        default="all",
        help="Target database mode (default: all — foundational Live + sample Playground)",
    )
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Truncate operational/sample tables in the target DB before seeding",
    )
    parser.add_argument(
        "--ensure-playground-db",
        action="store_true",
        help="Create the PostgreSQL playground database (and PostGIS/schema) if missing",
    )
    args = parser.parse_args()

    try:
        if args.ensure_playground_db or args.mode in ("all", "playground"):
            db_name = await ensure_playground_database_exists()
            print(f"Playground database ready: {db_name}")

        if args.mode in ("all", "live"):
            async with async_session_factory() as session:
                if args.clean:
                    await truncate_operational_tables(session)
                users, _rubric_id, criteria_map = await seed_foundational_data(session, commit=True)
            print(
                f"Live bootstrap complete (foundational only, clean={args.clean}): "
                f"{{'users': {len(users)}, 'rubric_criteria': {len(criteria_map)}}}"
            )

        if args.mode in ("all", "playground"):
            async with playground_session_factory() as session:
                counts = (
                    await reset_playground_database(session)
                    if args.clean
                    else await seed_database(session)
                )
            print(f"Playground seed complete (clean={args.clean}): {counts}")
    finally:
        await dispose_engines()


if __name__ == "__main__":
    asyncio.run(main())
