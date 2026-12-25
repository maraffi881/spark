from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.enums import (
    AuditActorType,
    CandidateStage,
    CollectionStage,
    DecisionTier,
    DemandLeadStatus,
    DemandSourceType,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    OrganizationType,
    RubricCategoryCode,
    SearchRingStatus,
)

# ---------------------------------------------------------------------------
# Organizations
# ---------------------------------------------------------------------------


class OrganizationCreate(BaseModel):
    name: str = Field(min_length=1, max_length=300)
    org_type: OrganizationType
    country_code: str = Field(default="KE", min_length=2, max_length=2)
    primary_contact_name: str | None = None
    primary_phone_e164: str | None = None
    primary_email: str | None = None
    tax_or_reg_id: str | None = None
    kyc_status: KycStatus = KycStatus.UNVERIFIED
    notes: str | None = None

    @field_validator("country_code")
    @classmethod
    def _upper_cc(cls, v: str) -> str:
        return v.upper()


class OrganizationUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=300)
    org_type: OrganizationType | None = None
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    primary_contact_name: str | None = None
    primary_phone_e164: str | None = None
    primary_email: str | None = None
    tax_or_reg_id: str | None = None
    kyc_status: KycStatus | None = None
    notes: str | None = None

    @field_validator("country_code")
    @classmethod
    def _upper_cc(cls, v: str | None) -> str | None:
        return v.upper() if v is not None else None


class OrganizationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    org_type: OrganizationType
    country_code: str
    primary_contact_name: str | None
    primary_phone_e164: str | None
    primary_email: str | None
    tax_or_reg_id: str | None
    kyc_status: KycStatus
    notes: str | None
    created_at: datetime


# ---------------------------------------------------------------------------
# Demand Leads
# ---------------------------------------------------------------------------


class DemandLeadCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    country_code: str = Field(default="KE", min_length=2, max_length=2)
    city_county: str = Field(min_length=1, max_length=150)
    source_type: DemandSourceType
    source_org_id: uuid.UUID | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    area_polygon: dict[str, Any] | None = None
    bike_count_0800: int | None = Field(default=None, ge=0)
    bike_count_1300: int | None = Field(default=None, ge=0)
    bike_count_1800: int | None = Field(default=None, ge=0)
    estimated_daily_riders: int | None = Field(default=None, ge=0)
    interview_notes: str | None = None
    status: DemandLeadStatus = DemandLeadStatus.NEW

    @model_validator(mode="after")
    def _check_coords_pair(self) -> DemandLeadCreate:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Both lat and lng must be provided together")
        return self


class DemandLeadUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    city_county: str | None = Field(default=None, min_length=1, max_length=150)
    source_type: DemandSourceType | None = None
    source_org_id: uuid.UUID | None = None
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    area_polygon: dict[str, Any] | None = None
    bike_count_0800: int | None = Field(default=None, ge=0)
    bike_count_1300: int | None = Field(default=None, ge=0)
    bike_count_1800: int | None = Field(default=None, ge=0)
    estimated_daily_riders: int | None = Field(default=None, ge=0)
    interview_notes: str | None = None
    status: DemandLeadStatus | None = None

    @model_validator(mode="after")
    def _check_coords_pair(self) -> DemandLeadUpdate:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Both lat and lng must be provided together")
        return self


class DemandLeadResponse(BaseModel):
    id: uuid.UUID
    title: str
    country_code: str
    city_county: str
    source_type: DemandSourceType
    source_org_id: uuid.UUID | None
    lat: float | None
    lng: float | None
    area_polygon: dict[str, Any] | None
    bike_count_0800: int | None
    bike_count_1300: int | None
    bike_count_1800: int | None
    estimated_daily_riders: int | None
    interview_notes: str | None
    status: DemandLeadStatus
    created_by: uuid.UUID | None
    created_at: datetime


# ---------------------------------------------------------------------------
# Search Rings & Cannibalization
# ---------------------------------------------------------------------------


class OperationalSiteConflictOut(BaseModel):
    inventory_site_id: str
    name: str
    operational_status: str
    distance_m: float


class ApprovedRingConflictOut(BaseModel):
    ring_id: uuid.UUID
    ring_code: str
    name: str
    status: str
    distance_m: float


class CannibalizationCheckOut(BaseModel):
    buffer_meters: int
    has_conflict: bool
    nearest_live_site_m: int | None
    operational_site_conflicts: list[OperationalSiteConflictOut]
    approved_ring_conflicts: list[ApprovedRingConflictOut]


class SearchRingCreate(BaseModel):
    ring_code: str = Field(min_length=2, max_length=64)
    name: str = Field(min_length=1, max_length=300)
    country_code: str = Field(default="KE", min_length=2, max_length=2)
    city_county: str = Field(min_length=1, max_length=150)
    center_lat: float = Field(ge=-90.0, le=90.0)
    center_lng: float = Field(ge=-180.0, le=180.0)
    radius_meters: int = Field(default=750, ge=100, le=5000)
    custom_boundary: dict[str, Any] | None = None
    priority_rank: int = Field(default=3, ge=1, le=5)
    min_buffer_meters: int = Field(default=1500, ge=100, le=50000)
    target_monthly_rent_cap: Decimal | None = Field(default=None, ge=0)
    currency_code: str = Field(default="KES", min_length=3, max_length=3)
    owner_user_id: uuid.UUID | None = None
    demand_lead_ids: list[uuid.UUID] = Field(default_factory=list)


class SearchRingUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=300)
    city_county: str | None = Field(default=None, min_length=1, max_length=150)
    center_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    center_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    radius_meters: int | None = Field(default=None, ge=100, le=5000)
    custom_boundary: dict[str, Any] | None = None
    status: SearchRingStatus | None = None
    priority_rank: int | None = Field(default=None, ge=1, le=5)
    min_buffer_meters: int | None = Field(default=None, ge=100, le=50000)
    target_monthly_rent_cap: Decimal | None = Field(default=None, ge=0)
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    owner_user_id: uuid.UUID | None = None
    demand_lead_ids: list[uuid.UUID] | None = None

    @model_validator(mode="after")
    def _check_center_pair(self) -> SearchRingUpdate:
        if (self.center_lat is None) != (self.center_lng is None):
            raise ValueError("Both center_lat and center_lng must be provided together")
        return self


class SearchRingLeadsLinkRequest(BaseModel):
    demand_lead_ids: list[uuid.UUID] = Field(min_length=1)


class SearchRingResponse(BaseModel):
    id: uuid.UUID
    ring_code: str
    name: str
    country_code: str
    city_county: str
    center_lat: float
    center_lng: float
    radius_meters: int
    custom_boundary: dict[str, Any] | None
    status: SearchRingStatus
    priority_rank: int
    min_buffer_meters: int
    nearest_live_site_m: int | None
    target_monthly_rent_cap: Decimal | None
    currency_code: str
    owner_user_id: uuid.UUID | None
    approved_by: uuid.UUID | None
    approved_at: datetime | None
    created_at: datetime
    demand_lead_ids: list[uuid.UUID] = Field(default_factory=list)
    candidate_count: int = 0
    cannibalization_check: CannibalizationCheckOut | None = None


# ---------------------------------------------------------------------------
# Graveyard Warnings & Cost Delta
# ---------------------------------------------------------------------------


class GraveyardProximityHitOut(BaseModel):
    candidate_id: uuid.UUID
    candidate_code: str
    name: str
    distance_m: float
    graveyard_reason_codes: list[str]
    graveyard_notes: str | None
    rejected_at: datetime | None


class CostDeltaBreakdownOut(BaseModel):
    currency_code: str
    extra_civil_capex: Decimal
    grid_tiein_capex: Decimal
    solar_bess_delta_capex: Decimal
    rent_36m_local: Decimal
    rent_source: str
    monthly_base_rent: Decimal | None
    rent_free_grace_months: int
    escalation_pct: Decimal | None
    escalation_interval_months: int | None
    cost_delta_3yr_local: Decimal
    cost_delta_3yr_usd: Decimal
    fx_rate_to_usd: Decimal


# ---------------------------------------------------------------------------
# Site Candidates
# ---------------------------------------------------------------------------


class SiteCandidateCreate(BaseModel):
    candidate_code: str = Field(min_length=2, max_length=64)
    search_ring_id: uuid.UUID
    name: str = Field(min_length=1, max_length=300)
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    parcel_polygon: dict[str, Any] | None = None
    address_description: str | None = None
    parcel_lr_number: str | None = None
    landlord_org_id: uuid.UUID | None = None
    is_host_site_partner: bool = False
    usable_area_sqm: Decimal | None = Field(default=None, ge=0)
    asking_rent_monthly: Decimal | None = Field(default=None, ge=0)
    currency_code: str = Field(default="KES", min_length=3, max_length=3)
    est_civil_capex_delta: Decimal | None = Field(default=None, ge=0)
    est_grid_tiein_capex: Decimal | None = Field(default=None, ge=0)
    est_solar_bess_delta: Decimal | None = Field(default=None, ge=0)
    fx_rate_to_usd: Decimal | None = Field(default=None, gt=0)


class SiteCandidateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=300)
    lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    parcel_polygon: dict[str, Any] | None = None
    address_description: str | None = None
    parcel_lr_number: str | None = None
    landlord_org_id: uuid.UUID | None = None
    is_host_site_partner: bool | None = None
    usable_area_sqm: Decimal | None = Field(default=None, ge=0)
    asking_rent_monthly: Decimal | None = Field(default=None, ge=0)
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    est_civil_capex_delta: Decimal | None = Field(default=None, ge=0)
    est_grid_tiein_capex: Decimal | None = Field(default=None, ge=0)
    est_solar_bess_delta: Decimal | None = Field(default=None, ge=0)
    fx_rate_to_usd: Decimal | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _check_coords_pair(self) -> SiteCandidateUpdate:
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Both lat and lng must be provided together")
        return self


class SiteCandidateResponse(BaseModel):
    id: uuid.UUID
    candidate_code: str
    search_ring_id: uuid.UUID
    name: str
    lat: float
    lng: float
    parcel_polygon: dict[str, Any] | None
    address_description: str | None
    parcel_lr_number: str | None
    landlord_org_id: uuid.UUID | None
    is_host_site_partner: bool
    usable_area_sqm: Decimal | None
    stage: CandidateStage
    knockout_status: KnockoutStatus
    graveyard_reason_codes: list[str] | None
    graveyard_notes: str | None
    rejected_at: datetime | None
    rejection_history: list[dict[str, Any]] = Field(default_factory=list)
    rubric_version_id: uuid.UUID | None
    provisional_score: Decimal | None
    score_completeness_pct: Decimal | None
    final_score: Decimal | None
    decision_tier: DecisionTier
    asking_rent_monthly: Decimal | None
    currency_code: str
    est_civil_capex_delta: Decimal | None
    est_grid_tiein_capex: Decimal | None
    est_solar_bess_delta: Decimal | None
    cost_delta_3yr_local: Decimal | None
    cost_delta_3yr_usd: Decimal | None
    fx_rate_to_usd: Decimal | None
    auto_enrichment_json: dict[str, Any] | None
    inventory_site_id: str | None
    scouted_by: uuid.UUID | None
    created_at: datetime
    updated_at: datetime
    graveyard_warnings: list[GraveyardProximityHitOut] = Field(default_factory=list)
    cost_delta_breakdown: CostDeltaBreakdownOut | None = None


# ---------------------------------------------------------------------------
# Knockouts, Reject & Reopen, Transitions
# ---------------------------------------------------------------------------


class KnockoutCheckItemIn(BaseModel):
    rule_code: KnockoutRuleCode
    result: KnockoutCheckResult
    evidence_note: str | None = None

    @model_validator(mode="after")
    def _validate_note(self) -> KnockoutCheckItemIn:
        if self.result in (
            KnockoutCheckResult.FAIL,
            KnockoutCheckResult.WAIVED_BY_ADMIN,
        ) and (not self.evidence_note or not self.evidence_note.strip()):
            raise ValueError(
                f"evidence_note is mandatory when result is {self.result.value}"
            )
        return self


class KnockoutBatchUpdateRequest(BaseModel):
    checks: list[KnockoutCheckItemIn] = Field(min_length=1)


class KnockoutSingleUpdateRequest(BaseModel):
    result: KnockoutCheckResult
    evidence_note: str | None = None

    @model_validator(mode="after")
    def _validate_note(self) -> KnockoutSingleUpdateRequest:
        if self.result in (
            KnockoutCheckResult.FAIL,
            KnockoutCheckResult.WAIVED_BY_ADMIN,
        ) and (not self.evidence_note or not self.evidence_note.strip()):
            raise ValueError(
                f"evidence_note is mandatory when result is {self.result.value}"
            )
        return self


class KnockoutCheckOut(BaseModel):
    id: uuid.UUID | None
    candidate_id: uuid.UUID
    rule_code: KnockoutRuleCode
    result: KnockoutCheckResult
    evidence_note: str | None
    checked_by: uuid.UUID | None
    checked_at: datetime | None


class CandidateKnockoutsResponse(BaseModel):
    candidate_id: uuid.UUID
    knockout_status: KnockoutStatus
    checks: list[KnockoutCheckOut]


class CandidateRejectRequest(BaseModel):
    graveyard_reason_codes: list[str] = Field(min_length=1)
    graveyard_notes: str = Field(min_length=3)

    @field_validator("graveyard_reason_codes")
    @classmethod
    def _clean_reason_codes(cls, v: list[str]) -> list[str]:
        cleaned = [code.strip().upper() for code in v if code and code.strip()]
        if not cleaned:
            raise ValueError("At least one non-empty graveyard_reason_code is required")
        # Deduplicate while preserving order
        return list(dict.fromkeys(cleaned))


class CandidateReopenRequest(BaseModel):
    reopen_notes: str = Field(min_length=3)
    target_search_ring_id: uuid.UUID | None = None
    target_stage: Literal[
        CandidateStage.DRAFT_INTAKE, CandidateStage.KNOCKOUT_REVIEW
    ] = CandidateStage.DRAFT_INTAKE


class CandidateTransitionRequest(BaseModel):
    target_stage: CandidateStage
    notes: str | None = None
    inventory_site_id: str | None = None


class CandidateTransitionResponse(BaseModel):
    candidate_id: uuid.UUID
    candidate_code: str
    previous_stage: CandidateStage
    current_stage: CandidateStage
    knockout_status: KnockoutStatus
    decision_tier: DecisionTier
    inventory_site_id: str | None
    candidate: SiteCandidateResponse


# ---------------------------------------------------------------------------
# Rubric & Scoring
# ---------------------------------------------------------------------------


class RubricCriterionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    rubric_version_id: uuid.UUID
    category_code: RubricCategoryCode
    criterion_code: str
    display_name: str
    weight_points: Decimal
    collection_stage: CollectionStage
    anchor_1_desc: str
    anchor_3_desc: str
    anchor_5_desc: str


class RubricVersionOut(BaseModel):
    id: uuid.UUID
    version_label: str
    is_active: bool
    green_threshold: Decimal
    amber_threshold: Decimal
    total_weight: Decimal
    created_at: datetime
    criteria: list[RubricCriterionOut]


class CandidateScoreItemIn(BaseModel):
    criterion_id: uuid.UUID | None = None
    criterion_code: str | None = None
    score_1_to_5: int = Field(ge=1, le=5)
    source_stage: CollectionStage | None = None
    rationale: str | None = None

    @model_validator(mode="after")
    def _require_criterion_ref(self) -> CandidateScoreItemIn:
        if self.criterion_id is None and not self.criterion_code:
            raise ValueError("Either criterion_id or criterion_code must be provided")
        return self


class CandidateScoreBatchRequest(BaseModel):
    scores: list[CandidateScoreItemIn] = Field(min_length=1)


class CandidateScoreOut(BaseModel):
    id: uuid.UUID
    candidate_id: uuid.UUID
    criterion_id: uuid.UUID
    criterion_code: str
    category_code: RubricCategoryCode
    display_name: str
    weight_points: Decimal
    score_1_to_5: int
    weighted_points: Decimal
    source_stage: CollectionStage
    rationale: str | None
    scored_by: uuid.UUID | None
    scored_at: datetime


class CandidateScoresResponse(BaseModel):
    candidate_id: uuid.UUID
    rubric_version_id: uuid.UUID
    rubric_version_label: str
    green_threshold: Decimal
    amber_threshold: Decimal
    scored_criteria_count: int
    total_criteria_count: int
    provisional_score: Decimal | None
    score_completeness_pct: Decimal
    final_score: Decimal | None
    decision_tier: DecisionTier
    scores: list[CandidateScoreOut]


# ---------------------------------------------------------------------------
# Map GeoJSON & Audit Logs
# ---------------------------------------------------------------------------


class GeoJsonFeature(BaseModel):
    type: Literal["Feature"] = "Feature"
    id: str
    geometry: dict[str, Any]
    properties: dict[str, Any]


class MapGeoJsonResponse(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[GeoJsonFeature]
    metadata: dict[str, Any]


class AuditLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    entity_type: str
    entity_id: uuid.UUID
    action: str
    actor_user_id: uuid.UUID | None
    actor_type: AuditActorType
    before_json: dict[str, Any] | None
    after_json: dict[str, Any] | None
    created_at: datetime
