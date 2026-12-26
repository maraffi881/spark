from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from geoalchemy2 import Geography
from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy import Enum as SAEnum
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import SITE_PLANNER_SCHEMA, Base
from app.models.enums import (
    AlertSeverity,
    AlertStatus,
    AlertType,
    AuditActorType,
    CandidateStage,
    CollectionStage,
    ContractStatus,
    ContractType,
    DecisionTier,
    DemandLeadStatus,
    DemandSourceType,
    HandoffSyncStatus,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    MediaTag,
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


def pg_enum(enum_cls: type, name: str) -> SAEnum:
    return SAEnum(
        enum_cls,
        name=name,
        schema=SITE_PLANNER_SCHEMA,
        create_constraint=False,
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    full_name: Mapped[str] = mapped_column(Text, nullable=False)
    phone_e164: Mapped[str | None] = mapped_column(Text, nullable=True)
    role: Mapped[UserRole] = mapped_column(pg_enum(UserRole, "user_role"), nullable=False)
    password_hash: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Organization(Base):
    __tablename__ = "organizations"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    org_type: Mapped[OrganizationType] = mapped_column(
        pg_enum(OrganizationType, "organization_type"), nullable=False
    )
    country_code: Mapped[str] = mapped_column(CHAR(2), nullable=False, server_default="KE")
    primary_contact_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    primary_phone_e164: Mapped[str | None] = mapped_column(Text, nullable=True)
    primary_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    tax_or_reg_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    kyc_status: Mapped[KycStatus] = mapped_column(
        pg_enum(KycStatus, "kyc_status"),
        nullable=False,
        server_default=KycStatus.UNVERIFIED.value,
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class DemandLead(Base):
    __tablename__ = "demand_leads"
    __table_args__ = (
        Index("ix_demand_leads_location_point_gist", "location_point", postgresql_using="gist"),
        Index("ix_demand_leads_area_polygon_gist", "area_polygon", postgresql_using="gist"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    country_code: Mapped[str] = mapped_column(CHAR(2), nullable=False, server_default="KE")
    city_county: Mapped[str] = mapped_column(Text, nullable=False)
    source_type: Mapped[DemandSourceType] = mapped_column(
        pg_enum(DemandSourceType, "demand_source_type"), nullable=False
    )
    source_org_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.organizations.id"), nullable=True
    )
    location_point: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True
    )
    area_polygon: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True
    )
    bike_count_0800: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bike_count_1300: Mapped[int | None] = mapped_column(Integer, nullable=True)
    bike_count_1800: Mapped[int | None] = mapped_column(Integer, nullable=True)
    estimated_daily_riders: Mapped[int | None] = mapped_column(Integer, nullable=True)
    interview_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[DemandLeadStatus] = mapped_column(
        pg_enum(DemandLeadStatus, "demand_lead_status"),
        nullable=False,
        server_default=DemandLeadStatus.NEW.value,
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class SearchRing(Base):
    __tablename__ = "search_rings"
    __table_args__ = (
        CheckConstraint("radius_meters BETWEEN 100 AND 5000", name="radius_meters_range"),
        CheckConstraint("priority_rank BETWEEN 1 AND 5", name="priority_rank_range"),
        Index("ix_search_rings_center_point_gist", "center_point", postgresql_using="gist"),
        Index("ix_search_rings_custom_boundary_gist", "custom_boundary", postgresql_using="gist"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ring_code: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    country_code: Mapped[str] = mapped_column(CHAR(2), nullable=False, server_default="KE")
    city_county: Mapped[str] = mapped_column(Text, nullable=False)
    center_point: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False
    )
    radius_meters: Mapped[int] = mapped_column(Integer, nullable=False, server_default="750")
    custom_boundary: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True
    )
    status: Mapped[SearchRingStatus] = mapped_column(
        pg_enum(SearchRingStatus, "search_ring_status"),
        nullable=False,
        server_default=SearchRingStatus.PROPOSED.value,
    )
    priority_rank: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="3")
    min_buffer_meters: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1500")
    nearest_live_site_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    target_monthly_rent_cap: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(CHAR(3), nullable=False, server_default="KES")
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    candidates: Mapped[list[SiteCandidate]] = relationship(back_populates="search_ring")


class SearchRingLead(Base):
    __tablename__ = "search_ring_leads"

    search_ring_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.search_rings.id", ondelete="CASCADE"),
        primary_key=True,
    )
    demand_lead_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.demand_leads.id", ondelete="CASCADE"),
        primary_key=True,
    )


class RubricVersion(Base):
    __tablename__ = "rubric_versions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    version_label: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    green_threshold: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, server_default="80.00"
    )
    amber_threshold: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, server_default="65.00"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    criteria: Mapped[list[RubricCriterion]] = relationship(
        back_populates="rubric_version", cascade="all, delete-orphan"
    )


class RubricCriterion(Base):
    __tablename__ = "rubric_criteria"
    __table_args__ = (
        UniqueConstraint("rubric_version_id", "criterion_code", name="uq_rubric_criterion_code"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    rubric_version_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.rubric_versions.id", ondelete="CASCADE"),
        nullable=False,
    )
    category_code: Mapped[RubricCategoryCode] = mapped_column(
        pg_enum(RubricCategoryCode, "rubric_category_code"), nullable=False
    )
    criterion_code: Mapped[str] = mapped_column(Text, nullable=False)
    display_name: Mapped[str] = mapped_column(Text, nullable=False)
    weight_points: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    collection_stage: Mapped[CollectionStage] = mapped_column(
        pg_enum(CollectionStage, "collection_stage"), nullable=False
    )
    anchor_1_desc: Mapped[str] = mapped_column(Text, nullable=False)
    anchor_3_desc: Mapped[str] = mapped_column(Text, nullable=False)
    anchor_5_desc: Mapped[str] = mapped_column(Text, nullable=False)

    rubric_version: Mapped[RubricVersion] = relationship(back_populates="criteria")


class SiteCandidate(Base):
    __tablename__ = "site_candidates"
    __table_args__ = (
        Index("ix_site_candidates_location_point_gist", "location_point", postgresql_using="gist"),
        Index("ix_site_candidates_parcel_polygon_gist", "parcel_polygon", postgresql_using="gist"),
        Index("ix_site_candidates_stage", "stage"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_code: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    search_ring_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.search_rings.id"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(Text, nullable=False)
    location_point: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False
    )
    parcel_polygon: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POLYGON", srid=4326, spatial_index=False), nullable=True
    )
    address_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    parcel_lr_number: Mapped[str | None] = mapped_column(Text, nullable=True)
    landlord_org_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.organizations.id"), nullable=True
    )
    is_host_site_partner: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    usable_area_sqm: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    stage: Mapped[CandidateStage] = mapped_column(
        pg_enum(CandidateStage, "candidate_stage"),
        nullable=False,
        server_default=CandidateStage.DRAFT_INTAKE.value,
    )
    knockout_status: Mapped[KnockoutStatus] = mapped_column(
        pg_enum(KnockoutStatus, "knockout_status"),
        nullable=False,
        server_default=KnockoutStatus.PENDING.value,
    )
    graveyard_reason_codes: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    graveyard_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    rubric_version_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.rubric_versions.id"), nullable=True
    )
    provisional_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    score_completeness_pct: Mapped[Decimal | None] = mapped_column(
        Numeric(5, 2), nullable=True, server_default="0.00"
    )
    final_score: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    decision_tier: Mapped[DecisionTier] = mapped_column(
        pg_enum(DecisionTier, "decision_tier"),
        nullable=False,
        server_default=DecisionTier.UNSCORED.value,
    )
    asking_rent_monthly: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(CHAR(3), nullable=False, server_default="KES")
    est_civil_capex_delta: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    est_grid_tiein_capex: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    est_solar_bess_delta: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    cost_delta_3yr_local: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    cost_delta_3yr_usd: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    fx_rate_to_usd: Mapped[Decimal | None] = mapped_column(Numeric(10, 4), nullable=True)
    auto_enrichment_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    inventory_site_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    scouted_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now()
    )

    search_ring: Mapped[SearchRing] = relationship(back_populates="candidates")


class ScoutSubmission(Base):
    __tablename__ = "scout_submissions"
    __table_args__ = (
        UniqueConstraint(
            "submitted_by",
            "client_local_id",
            name="uq_scout_submissions_user_client_local_id",
        ),
        Index(
            "ix_scout_submissions_raw_gps_point_gist", "raw_gps_point", postgresql_using="gist"
        ),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    client_local_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    candidate_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id"), nullable=True
    )
    channel: Mapped[SubmissionChannel] = mapped_column(
        pg_enum(SubmissionChannel, "submission_channel"),
        nullable=False,
        server_default=SubmissionChannel.MOBILE_PWA.value,
    )
    submitted_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=False
    )
    raw_gps_point: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True
    )
    gps_accuracy_m: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    captured_offline_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    voice_note_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    voice_transcript: Mapped[str | None] = mapped_column(Text, nullable=True)
    ai_extracted_payload: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    missing_items: Mapped[list[str] | None] = mapped_column(ARRAY(Text), nullable=True)
    review_status: Mapped[SubmissionReviewStatus] = mapped_column(
        pg_enum(SubmissionReviewStatus, "submission_review_status"),
        nullable=False,
        server_default=SubmissionReviewStatus.RAW.value,
    )
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class SiteMedia(Base):
    __tablename__ = "site_media"
    __table_args__ = (
        Index("ix_site_media_exif_gps_point_gist", "exif_gps_point", postgresql_using="gist"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        nullable=False,
    )
    submission_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.scout_submissions.id", ondelete="SET NULL"),
        nullable=True,
    )
    media_tag: Mapped[MediaTag] = mapped_column(
        pg_enum(MediaTag, "media_tag"), nullable=False
    )
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    mime_type: Mapped[str] = mapped_column(Text, nullable=False)
    exif_gps_point: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=True
    )
    captured_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class KnockoutCheck(Base):
    __tablename__ = "knockout_checks"
    __table_args__ = (
        UniqueConstraint("candidate_id", "rule_code", name="uq_knockout_candidate_rule"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        nullable=False,
    )
    rule_code: Mapped[KnockoutRuleCode] = mapped_column(
        pg_enum(KnockoutRuleCode, "knockout_rule_code"), nullable=False
    )
    result: Mapped[KnockoutCheckResult] = mapped_column(
        pg_enum(KnockoutCheckResult, "knockout_check_result"),
        nullable=False,
        server_default=KnockoutCheckResult.PENDING.value,
    )
    evidence_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    checked_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    checked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class CandidateScore(Base):
    __tablename__ = "candidate_scores"
    __table_args__ = (
        UniqueConstraint("candidate_id", "criterion_id", name="uq_candidate_criterion_score"),
        CheckConstraint("score_1_to_5 BETWEEN 1 AND 5", name="score_1_to_5_range"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        nullable=False,
    )
    criterion_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.rubric_criteria.id"),
        nullable=False,
    )
    score_1_to_5: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    weighted_points: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    source_stage: Mapped[CollectionStage] = mapped_column(
        pg_enum(CollectionStage, "collection_stage"), nullable=False
    )
    rationale: Mapped[str | None] = mapped_column(Text, nullable=True)
    scored_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    scored_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class TechnicalSiteSurvey(Base):
    __tablename__ = "technical_site_surveys"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    engineer_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    survey_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    kplc_transformer_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    distance_to_3phase_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    transformer_headroom_kva: Mapped[Decimal | None] = mapped_column(Numeric(8, 2), nullable=True)
    soil_type: Mapped[SoilType | None] = mapped_column(
        pg_enum(SoilType, "soil_type"), nullable=True
    )
    drainage_plan: Mapped[str | None] = mapped_column(Text, nullable=True)
    planned_charging_bays: Mapped[int | None] = mapped_column(Integer, nullable=True)
    planned_solar_kwp: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    planned_bess_kwh: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    ecosystem_stalls_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    binding_capex_civil: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    binding_capex_grid: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    binding_capex_solar_power: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(CHAR(3), nullable=False, server_default="KES")
    tss_status: Mapped[TssStatus] = mapped_column(
        pg_enum(TssStatus, "tss_status"),
        nullable=False,
        server_default=TssStatus.SCHEDULED.value,
    )
    approved_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ContractLease(Base):
    __tablename__ = "contracts_leases"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        nullable=False,
    )
    landlord_org_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.organizations.id"), nullable=True
    )
    contract_type: Mapped[ContractType] = mapped_column(
        pg_enum(ContractType, "contract_type"), nullable=False
    )
    status: Mapped[ContractStatus] = mapped_column(
        pg_enum(ContractStatus, "contract_status"),
        nullable=False,
        server_default=ContractStatus.DRAFT.value,
    )
    ardhisasa_title_verified: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    title_search_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    monthly_base_rent: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    revenue_share_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    security_deposit: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(CHAR(3), nullable=False, server_default="KES")
    term_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rent_free_grace_months: Mapped[int | None] = mapped_column(
        Integer, nullable=True, server_default="0"
    )
    escalation_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    escalation_interval_months: Mapped[int | None] = mapped_column(Integer, nullable=True)
    has_permit_escape_clause: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    permits_subletting_ecosystem: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    has_equipment_removal_right: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="false"
    )
    signed_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    commencement_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    document_media_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_media.id"), nullable=True
    )


class PermitUtilityTask(Base):
    __tablename__ = "permit_utility_tasks"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id", ondelete="CASCADE"),
        nullable=False,
    )
    category: Mapped[PermitCategory] = mapped_column(
        pg_enum(PermitCategory, "permit_category"), nullable=False
    )
    authority_name: Mapped[str] = mapped_column(Text, nullable=False)
    reference_number: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[PermitStatus] = mapped_column(
        pg_enum(PermitStatus, "permit_status"),
        nullable=False,
        server_default=PermitStatus.NOT_STARTED.value,
    )
    is_mandatory_for_ntp: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default="true"
    )
    quoted_fee_amount: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    currency_code: Mapped[str] = mapped_column(CHAR(3), nullable=False, server_default="KES")
    submitted_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_or_expiry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    approved_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    owner_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    blocker_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    certificate_media_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_media.id"), nullable=True
    )


class InventoryHandoffSnapshot(Base):
    __tablename__ = "inventory_handoff_snapshots"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(f"{SITE_PLANNER_SCHEMA}.site_candidates.id"),
        unique=True,
        nullable=False,
    )
    inventory_site_id: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    ntp_issued_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    ntp_issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    snapshot_payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    sync_status: Mapped[HandoffSyncStatus] = mapped_column(
        pg_enum(HandoffSyncStatus, "handoff_sync_status"),
        nullable=False,
        server_default=HandoffSyncStatus.EXPORTED_MANUAL.value,
    )
    synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OperationalSiteMirror(Base):
    __tablename__ = "operational_sites_mirror"
    __table_args__ = (
        Index(
            "ix_operational_sites_mirror_location_point_gist",
            "location_point",
            postgresql_using="gist",
        ),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    inventory_site_id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    location_point: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False), nullable=False
    )
    operational_status: Mapped[OperationalSiteStatus] = mapped_column(
        pg_enum(OperationalSiteStatus, "operational_site_status"), nullable=False
    )
    charging_bays: Mapped[int | None] = mapped_column(Integer, nullable=True)
    avg_daily_utilization_pct: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    avg_daily_kwh: Mapped[Decimal | None] = mapped_column(Numeric(10, 2), nullable=True)
    last_synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class ActivityAuditLog(Base):
    __tablename__ = "activity_audit_log"
    __table_args__ = (
        Index("ix_activity_audit_log_entity", "entity_type", "entity_id"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    action: Mapped[str] = mapped_column(Text, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    actor_type: Mapped[AuditActorType] = mapped_column(
        pg_enum(AuditActorType, "audit_actor_type"),
        nullable=False,
        server_default=AuditActorType.HUMAN.value,
    )
    before_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    after_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (
        Index("ix_alerts_status_severity", "status", "severity"),
        Index("ix_alerts_entity", "entity_type", "entity_id"),
        {"schema": SITE_PLANNER_SCHEMA},
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    dedup_key: Mapped[str] = mapped_column(Text, unique=True, nullable=False)
    alert_type: Mapped[AlertType] = mapped_column(
        pg_enum(AlertType, "alert_type"), nullable=False
    )
    severity: Mapped[AlertSeverity] = mapped_column(
        pg_enum(AlertSeverity, "alert_severity"),
        nullable=False,
        server_default=AlertSeverity.WARNING.value,
    )
    status: Mapped[AlertStatus] = mapped_column(
        pg_enum(AlertStatus, "alert_status"),
        nullable=False,
        server_default=AlertStatus.OPEN.value,
    )
    entity_type: Mapped[str] = mapped_column(Text, nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    acknowledged_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey(f"{SITE_PLANNER_SCHEMA}.users.id"), nullable=True
    )
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    email_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
