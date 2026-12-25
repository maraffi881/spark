"""Initial SPARK Site Planner PostGIS schema.

Revision ID: 0001_initial_site_planner
Revises:
Create Date: 2026-12-25
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from geoalchemy2 import Geography
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0001_initial_site_planner"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "site_planner"


def _enum(name: str, values: list[str]) -> postgresql.ENUM:
    return postgresql.ENUM(*values, name=name, schema=SCHEMA, create_type=False)


ENUM_DEFS: list[tuple[str, list[str]]] = [
    ("user_role", ["ADMIN", "ACQUISITION_MGR", "FIELD_SCOUT", "ENGINEER", "LEGAL", "VIEWER"]),
    (
        "organization_type",
        [
            "LANDLORD_INDIVIDUAL",
            "LANDLORD_CORPORATE",
            "HOST_SITE_CHAIN",
            "RIDER_ASSOCIATION",
            "EV_FINANCIER",
            "UTILITY_DSO",
            "REGULATOR",
            "CONTRACTOR",
        ],
    ),
    ("kyc_status", ["UNVERIFIED", "PENDING", "VERIFIED", "FLAGGED"]),
    (
        "demand_source_type",
        [
            "RIDER_ASSOCIATION",
            "SCOUT_STAGE_COUNT",
            "SHADOW_PETROL_SWAP",
            "TRIP_ANCHOR",
            "FINANCIER_HEATMAP",
            "HOST_SITE_OFFER",
            "LIVE_STATION_SPILLOVER",
        ],
    ),
    ("demand_lead_status", ["NEW", "VALIDATED", "ASSIGNED_TO_RING", "DISMISSED"]),
    (
        "search_ring_status",
        ["PROPOSED", "APPROVED", "SCOUTING", "SITE_LOCKED", "FULFILLED", "ON_HOLD", "CANCELLED"],
    ),
    (
        "candidate_stage",
        [
            "DRAFT_INTAKE",
            "KNOCKOUT_REVIEW",
            "SCORING_FIRST_VISIT",
            "SHORTLISTED",
            "LOI_SIGNED",
            "SITE_LOCKED_4A",
            "RTB_NTP_4B",
            "GRADUATED_TO_INVENTORY",
            "RESERVE_BACKUP",
            "REJECTED_GRAVEYARD",
        ],
    ),
    ("knockout_status", ["PENDING", "PASSED", "FAILED"]),
    ("decision_tier", ["UNSCORED", "GREEN", "AMBER", "RED"]),
    ("submission_channel", ["MOBILE_PWA", "WEB_MANUAL"]),
    ("submission_review_status", ["RAW", "NEEDS_FOLLOWUP", "VERIFIED", "DISCARDED"]),
    (
        "media_tag",
        [
            "STREET_ACCESS",
            "LOT_INTERIOR",
            "SKY_VIEW_SHADING",
            "TRANSFORMER_POLE",
            "NEIGHBORS",
            "TSS_DRAWING",
            "TITLE_DOC",
            "LEASE_PDF",
            "PERMIT_PDF",
            "OTHER",
        ],
    ),
    (
        "knockout_rule_code",
        [
            "TITLE_AUTHORITY",
            "ROAD_RESERVE",
            "HV_WAYLEAVE",
            "MIN_FOOTPRINT_250SQM",
            "SEVERE_FLOOD_RISK",
            "PERMANENT_SHADING_25PCT",
            "NO_SUBLETTING_COMMERCIAL",
        ],
    ),
    ("knockout_check_result", ["PENDING", "PASS", "FAIL", "WAIVED_BY_ADMIN"]),
    (
        "rubric_category_code",
        [
            "DEMAND_ACCESS",
            "SOLAR_FOOTPRINT",
            "GRID_UTILITY",
            "COMMERCIAL_LEGAL",
            "ECOSYSTEM_PARTNER",
        ],
    ),
    ("collection_stage", ["AUTO_ENRICHED", "FIRST_VISIT", "TSS"]),
    ("soil_type", ["PAVED", "COMPACTED_MURRAM", "RED_SOIL", "ROCKY", "BLACK_COTTON"]),
    ("tss_status", ["SCHEDULED", "IN_PROGRESS", "SUBMITTED", "APPROVED", "FAILED_TECHNICAL"]),
    ("contract_type", ["LOI", "CONDITIONAL_LEASE", "FULL_LEASE", "HOST_SITE_REV_SHARE"]),
    (
        "contract_status",
        ["DRAFT", "IN_NEGOTIATION", "SIGNED_CONDITIONAL", "ACTIVE", "EXPIRED", "TERMINATED"],
    ),
    (
        "permit_category",
        [
            "DSO_GRID_INTERCONNECTION",
            "ENERGY_REGULATOR_EPRA",
            "ENVIRONMENTAL_NEMA",
            "COUNTY_ZONING_CHANGE_OF_USER",
            "COUNTY_BUILDING_CANOPY",
            "COUNTY_SBP",
            "PUBLIC_HEALTH_CAFE_SHOWER",
            "FIRE_SAFETY_BATTERY",
            "WAYLEAVE_TRENCHING",
        ],
    ),
    (
        "permit_status",
        [
            "NOT_STARTED",
            "DOCS_PREPARING",
            "SUBMITTED",
            "INSPECTION_SCHEDULED",
            "QUOTED_AWAITING_PAYMENT",
            "APPROVED",
            "REJECTED",
            "BLOCKED",
        ],
    ),
    ("handoff_sync_status", ["EXPORTED_MANUAL", "WEBHOOK_PENDING", "SYNCED", "SYNC_FAILED"]),
    ("operational_site_status", ["BUILDING", "LIVE", "DECOMMISSIONED"]),
    ("audit_actor_type", ["HUMAN", "AI_AGENT", "SYSTEM"]),
]


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}")

    enums: dict[str, postgresql.ENUM] = {}
    for enum_name, values in ENUM_DEFS:
        enum_type = postgresql.ENUM(*values, name=enum_name, schema=SCHEMA, create_type=True)
        enum_type.create(op.get_bind(), checkfirst=True)
        enums[enum_name] = _enum(enum_name, values)

    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.Text(), nullable=False, unique=True),
        sa.Column("full_name", sa.Text(), nullable=False),
        sa.Column("phone_e164", sa.Text(), nullable=True),
        sa.Column("role", enums["user_role"], nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )

    op.create_table(
        "organizations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("org_type", enums["organization_type"], nullable=False),
        sa.Column("country_code", sa.CHAR(2), nullable=False, server_default="KE"),
        sa.Column("primary_contact_name", sa.Text(), nullable=True),
        sa.Column("primary_phone_e164", sa.Text(), nullable=True),
        sa.Column("primary_email", sa.Text(), nullable=True),
        sa.Column("tax_or_reg_id", sa.Text(), nullable=True),
        sa.Column("kyc_status", enums["kyc_status"], nullable=False, server_default="UNVERIFIED"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )

    op.create_table(
        "demand_leads",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("country_code", sa.CHAR(2), nullable=False, server_default="KE"),
        sa.Column("city_county", sa.Text(), nullable=False),
        sa.Column("source_type", enums["demand_source_type"], nullable=False),
        sa.Column("source_org_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.organizations.id"), nullable=True),
        sa.Column("location_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True),
        sa.Column("area_polygon", Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True),
        sa.Column("bike_count_0800", sa.Integer(), nullable=True),
        sa.Column("bike_count_1300", sa.Integer(), nullable=True),
        sa.Column("bike_count_1800", sa.Integer(), nullable=True),
        sa.Column("estimated_daily_riders", sa.Integer(), nullable=True),
        sa.Column("interview_notes", sa.Text(), nullable=True),
        sa.Column("status", enums["demand_lead_status"], nullable=False, server_default="NEW"),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_index("ix_demand_leads_location_point_gist", "demand_leads", ["location_point"], schema=SCHEMA, postgresql_using="gist")
    op.create_index("ix_demand_leads_area_polygon_gist", "demand_leads", ["area_polygon"], schema=SCHEMA, postgresql_using="gist")

    op.create_table(
        "search_rings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("ring_code", sa.Text(), nullable=False, unique=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("country_code", sa.CHAR(2), nullable=False, server_default="KE"),
        sa.Column("city_county", sa.Text(), nullable=False),
        sa.Column("center_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False),
        sa.Column("radius_meters", sa.Integer(), nullable=False, server_default="750"),
        sa.Column("custom_boundary", Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True),
        sa.Column("status", enums["search_ring_status"], nullable=False, server_default="PROPOSED"),
        sa.Column("priority_rank", sa.SmallInteger(), nullable=False, server_default="3"),
        sa.Column("min_buffer_meters", sa.Integer(), nullable=False, server_default="1500"),
        sa.Column("nearest_live_site_m", sa.Integer(), nullable=True),
        sa.Column("target_monthly_rent_cap", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency_code", sa.CHAR(3), nullable=False, server_default="KES"),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("approved_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("radius_meters BETWEEN 100 AND 5000", name="ck_search_rings_radius_meters_range"),
        sa.CheckConstraint("priority_rank BETWEEN 1 AND 5", name="ck_search_rings_priority_rank_range"),
        schema=SCHEMA,
    )
    op.create_index("ix_search_rings_center_point_gist", "search_rings", ["center_point"], schema=SCHEMA, postgresql_using="gist")
    op.create_index("ix_search_rings_custom_boundary_gist", "search_rings", ["custom_boundary"], schema=SCHEMA, postgresql_using="gist")

    op.create_table(
        "search_ring_leads",
        sa.Column("search_ring_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.search_rings.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("demand_lead_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.demand_leads.id", ondelete="CASCADE"), primary_key=True),
        schema=SCHEMA,
    )

    op.create_table(
        "rubric_versions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("version_label", sa.Text(), nullable=False, unique=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("green_threshold", sa.Numeric(5, 2), nullable=False, server_default="80.00"),
        sa.Column("amber_threshold", sa.Numeric(5, 2), nullable=False, server_default="65.00"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )

    op.create_table(
        "rubric_criteria",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("rubric_version_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.rubric_versions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category_code", enums["rubric_category_code"], nullable=False),
        sa.Column("criterion_code", sa.Text(), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=False),
        sa.Column("weight_points", sa.Numeric(5, 2), nullable=False),
        sa.Column("collection_stage", enums["collection_stage"], nullable=False),
        sa.Column("anchor_1_desc", sa.Text(), nullable=False),
        sa.Column("anchor_3_desc", sa.Text(), nullable=False),
        sa.Column("anchor_5_desc", sa.Text(), nullable=False),
        sa.UniqueConstraint("rubric_version_id", "criterion_code", name="uq_rubric_criterion_code"),
        schema=SCHEMA,
    )

    op.create_table(
        "site_candidates",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_code", sa.Text(), nullable=False, unique=True),
        sa.Column("search_ring_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.search_rings.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("location_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False),
        sa.Column("parcel_polygon", Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True),
        sa.Column("address_description", sa.Text(), nullable=True),
        sa.Column("parcel_lr_number", sa.Text(), nullable=True),
        sa.Column("landlord_org_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.organizations.id"), nullable=True),
        sa.Column("is_host_site_partner", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("usable_area_sqm", sa.Numeric(8, 2), nullable=True),
        sa.Column("stage", enums["candidate_stage"], nullable=False, server_default="DRAFT_INTAKE"),
        sa.Column("knockout_status", enums["knockout_status"], nullable=False, server_default="PENDING"),
        sa.Column("graveyard_reason_codes", postgresql.ARRAY(sa.Text()), nullable=True),
        sa.Column("graveyard_notes", sa.Text(), nullable=True),
        sa.Column("rejected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rubric_version_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.rubric_versions.id"), nullable=True),
        sa.Column("provisional_score", sa.Numeric(5, 2), nullable=True),
        sa.Column("score_completeness_pct", sa.Numeric(5, 2), nullable=True, server_default="0.00"),
        sa.Column("final_score", sa.Numeric(5, 2), nullable=True),
        sa.Column("decision_tier", enums["decision_tier"], nullable=False, server_default="UNSCORED"),
        sa.Column("asking_rent_monthly", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency_code", sa.CHAR(3), nullable=False, server_default="KES"),
        sa.Column("est_civil_capex_delta", sa.Numeric(14, 2), nullable=True),
        sa.Column("est_grid_tiein_capex", sa.Numeric(14, 2), nullable=True),
        sa.Column("est_solar_bess_delta", sa.Numeric(14, 2), nullable=True),
        sa.Column("cost_delta_3yr_local", sa.Numeric(14, 2), nullable=True),
        sa.Column("cost_delta_3yr_usd", sa.Numeric(14, 2), nullable=True),
        sa.Column("fx_rate_to_usd", sa.Numeric(10, 4), nullable=True),
        sa.Column("auto_enrichment_json", postgresql.JSONB(), nullable=True),
        sa.Column("inventory_site_id", sa.Text(), nullable=True),
        sa.Column("scouted_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_index("ix_site_candidates_location_point_gist", "site_candidates", ["location_point"], schema=SCHEMA, postgresql_using="gist")
    op.create_index("ix_site_candidates_parcel_polygon_gist", "site_candidates", ["parcel_polygon"], schema=SCHEMA, postgresql_using="gist")
    op.create_index("ix_site_candidates_stage", "site_candidates", ["stage"], schema=SCHEMA)

    op.create_table(
        "scout_submissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("client_local_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id"), nullable=True),
        sa.Column("channel", enums["submission_channel"], nullable=False, server_default="MOBILE_PWA"),
        sa.Column("submitted_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=False),
        sa.Column("raw_gps_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True),
        sa.Column("gps_accuracy_m", sa.Numeric(6, 2), nullable=True),
        sa.Column("captured_offline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("voice_note_url", sa.Text(), nullable=True),
        sa.Column("voice_transcript", sa.Text(), nullable=True),
        sa.Column("ai_extracted_payload", postgresql.JSONB(), nullable=True),
        sa.Column("missing_items", postgresql.ARRAY(sa.Text()), nullable=True),
        sa.Column("review_status", enums["submission_review_status"], nullable=False, server_default="RAW"),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("submitted_by", "client_local_id", name="uq_scout_submissions_user_client_local_id"),
        schema=SCHEMA,
    )
    op.create_index("ix_scout_submissions_raw_gps_point_gist", "scout_submissions", ["raw_gps_point"], schema=SCHEMA, postgresql_using="gist")

    op.create_table(
        "site_media",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("submission_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.scout_submissions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("media_tag", enums["media_tag"], nullable=False),
        sa.Column("storage_key", sa.Text(), nullable=False),
        sa.Column("mime_type", sa.Text(), nullable=False),
        sa.Column("exif_gps_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True),
        sa.Column("captured_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("uploaded_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_index("ix_site_media_exif_gps_point_gist", "site_media", ["exif_gps_point"], schema=SCHEMA, postgresql_using="gist")

    op.create_table(
        "knockout_checks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rule_code", enums["knockout_rule_code"], nullable=False),
        sa.Column("result", enums["knockout_check_result"], nullable=False, server_default="PENDING"),
        sa.Column("evidence_note", sa.Text(), nullable=True),
        sa.Column("checked_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("candidate_id", "rule_code", name="uq_knockout_candidate_rule"),
        schema=SCHEMA,
    )

    op.create_table(
        "candidate_scores",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("criterion_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.rubric_criteria.id"), nullable=False),
        sa.Column("score_1_to_5", sa.SmallInteger(), nullable=False),
        sa.Column("weighted_points", sa.Numeric(5, 2), nullable=False),
        sa.Column("source_stage", enums["collection_stage"], nullable=False),
        sa.Column("rationale", sa.Text(), nullable=True),
        sa.Column("scored_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("scored_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("candidate_id", "criterion_id", name="uq_candidate_criterion_score"),
        sa.CheckConstraint("score_1_to_5 BETWEEN 1 AND 5", name="ck_candidate_scores_score_1_to_5_range"),
        schema=SCHEMA,
    )

    op.create_table(
        "technical_site_surveys",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("engineer_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("survey_date", sa.Date(), nullable=True),
        sa.Column("kplc_transformer_id", sa.Text(), nullable=True),
        sa.Column("distance_to_3phase_m", sa.Integer(), nullable=True),
        sa.Column("transformer_headroom_kva", sa.Numeric(8, 2), nullable=True),
        sa.Column("soil_type", enums["soil_type"], nullable=True),
        sa.Column("drainage_plan", sa.Text(), nullable=True),
        sa.Column("planned_charging_bays", sa.Integer(), nullable=True),
        sa.Column("planned_solar_kwp", sa.Numeric(6, 2), nullable=True),
        sa.Column("planned_bess_kwh", sa.Numeric(6, 2), nullable=True),
        sa.Column("ecosystem_stalls_json", postgresql.JSONB(), nullable=True),
        sa.Column("binding_capex_civil", sa.Numeric(14, 2), nullable=True),
        sa.Column("binding_capex_grid", sa.Numeric(14, 2), nullable=True),
        sa.Column("binding_capex_solar_power", sa.Numeric(14, 2), nullable=True),
        sa.Column("currency_code", sa.CHAR(3), nullable=False, server_default="KES"),
        sa.Column("tss_status", enums["tss_status"], nullable=False, server_default="SCHEDULED"),
        sa.Column("approved_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        schema=SCHEMA,
    )

    op.create_table(
        "contracts_leases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("landlord_org_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.organizations.id"), nullable=True),
        sa.Column("contract_type", enums["contract_type"], nullable=False),
        sa.Column("status", enums["contract_status"], nullable=False, server_default="DRAFT"),
        sa.Column("ardhisasa_title_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("title_search_date", sa.Date(), nullable=True),
        sa.Column("monthly_base_rent", sa.Numeric(12, 2), nullable=True),
        sa.Column("revenue_share_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("security_deposit", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency_code", sa.CHAR(3), nullable=False, server_default="KES"),
        sa.Column("term_months", sa.Integer(), nullable=True),
        sa.Column("rent_free_grace_months", sa.Integer(), nullable=True, server_default="0"),
        sa.Column("escalation_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("escalation_interval_months", sa.Integer(), nullable=True),
        sa.Column("has_permit_escape_clause", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("permits_subletting_ecosystem", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("has_equipment_removal_right", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("signed_date", sa.Date(), nullable=True),
        sa.Column("commencement_date", sa.Date(), nullable=True),
        sa.Column("expiry_date", sa.Date(), nullable=True),
        sa.Column("document_media_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_media.id"), nullable=True),
        schema=SCHEMA,
    )

    op.create_table(
        "permit_utility_tasks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id", ondelete="CASCADE"), nullable=False),
        sa.Column("category", enums["permit_category"], nullable=False),
        sa.Column("authority_name", sa.Text(), nullable=False),
        sa.Column("reference_number", sa.Text(), nullable=True),
        sa.Column("status", enums["permit_status"], nullable=False, server_default="NOT_STARTED"),
        sa.Column("is_mandatory_for_ntp", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("quoted_fee_amount", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency_code", sa.CHAR(3), nullable=False, server_default="KES"),
        sa.Column("submitted_at", sa.Date(), nullable=True),
        sa.Column("due_or_expiry_date", sa.Date(), nullable=True),
        sa.Column("approved_at", sa.Date(), nullable=True),
        sa.Column("owner_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("blocker_notes", sa.Text(), nullable=True),
        sa.Column("certificate_media_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_media.id"), nullable=True),
        schema=SCHEMA,
    )

    op.create_table(
        "inventory_handoff_snapshots",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("candidate_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.site_candidates.id"), nullable=False, unique=True),
        sa.Column("inventory_site_id", sa.Text(), nullable=False, unique=True),
        sa.Column("ntp_issued_by", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("ntp_issued_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("snapshot_payload", postgresql.JSONB(), nullable=False),
        sa.Column("sync_status", enums["handoff_sync_status"], nullable=False, server_default="EXPORTED_MANUAL"),
        sa.Column("synced_at", sa.DateTime(timezone=True), nullable=True),
        schema=SCHEMA,
    )

    op.create_table(
        "operational_sites_mirror",
        sa.Column("inventory_site_id", sa.Text(), primary_key=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("location_point", Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False),
        sa.Column("operational_status", enums["operational_site_status"], nullable=False),
        sa.Column("charging_bays", sa.Integer(), nullable=True),
        sa.Column("avg_daily_utilization_pct", sa.Numeric(5, 2), nullable=True),
        sa.Column("avg_daily_kwh", sa.Numeric(10, 2), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_index("ix_operational_sites_mirror_location_point_gist", "operational_sites_mirror", ["location_point"], schema=SCHEMA, postgresql_using="gist")

    op.create_table(
        "activity_audit_log",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("entity_type", sa.Text(), nullable=False),
        sa.Column("entity_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("action", sa.Text(), nullable=False),
        sa.Column("actor_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey(f"{SCHEMA}.users.id"), nullable=True),
        sa.Column("actor_type", enums["audit_actor_type"], nullable=False, server_default="HUMAN"),
        sa.Column("before_json", postgresql.JSONB(), nullable=True),
        sa.Column("after_json", postgresql.JSONB(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        schema=SCHEMA,
    )
    op.create_index("ix_activity_audit_log_entity", "activity_audit_log", ["entity_type", "entity_id"], schema=SCHEMA)


def downgrade() -> None:
    for table in [
        "activity_audit_log",
        "operational_sites_mirror",
        "inventory_handoff_snapshots",
        "permit_utility_tasks",
        "contracts_leases",
        "technical_site_surveys",
        "candidate_scores",
        "knockout_checks",
        "site_media",
        "scout_submissions",
        "site_candidates",
        "rubric_criteria",
        "rubric_versions",
        "search_ring_leads",
        "search_rings",
        "demand_leads",
        "organizations",
        "users",
    ]:
        op.drop_table(table, schema=SCHEMA)

    for enum_name, _ in reversed(ENUM_DEFS):
        op.execute(f"DROP TYPE IF EXISTS {SCHEMA}.{enum_name}")
