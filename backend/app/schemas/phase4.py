from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import (
    CandidateStage,
    ContractStatus,
    ContractType,
    HandoffSyncStatus,
    KycStatus,
    MediaTag,
    PermitCategory,
    PermitStatus,
    SoilType,
    TssStatus,
)
from app.schemas.domain import CostDeltaBreakdownOut

# ---------------------------------------------------------------------------
# Document Vault / Site Media
# ---------------------------------------------------------------------------


class SiteMediaResponse(BaseModel):
    id: uuid.UUID
    candidate_id: uuid.UUID
    submission_id: uuid.UUID | None
    media_tag: MediaTag
    filename: str
    storage_key: str
    mime_type: str
    size_bytes: int | None = None
    download_url: str
    exif_lat: float | None = None
    exif_lng: float | None = None
    captured_at: datetime | None
    uploaded_by: uuid.UUID | None
    created_at: datetime


# ---------------------------------------------------------------------------
# Technical Site Survey (TSS)
# ---------------------------------------------------------------------------


class EcosystemStallsInput(BaseModel):
    cafe_sqm: Decimal | None = Field(default=None, ge=0)
    repair_sqm: Decimal | None = Field(default=None, ge=0)
    shower_sqm: Decimal | None = Field(default=None, ge=0)
    restroom_sqm: Decimal | None = Field(default=None, ge=0)
    shower_restroom_sqm: Decimal | None = Field(default=None, ge=0)
    notes: str | None = None


class TechnicalSiteSurveyUpsert(BaseModel):
    survey_date: date | None = None
    kplc_transformer_id: str | None = Field(default=None, max_length=200)
    distance_to_3phase_m: int | None = Field(default=None, ge=0)
    transformer_headroom_kva: Decimal | None = Field(default=None, ge=0)
    soil_type: SoilType | None = None
    drainage_plan: str | None = None
    planned_charging_bays: int | None = Field(default=None, ge=0, le=500)
    planned_solar_kwp: Decimal | None = Field(default=None, ge=0)
    planned_bess_kwh: Decimal | None = Field(default=None, ge=0)
    ecosystem_stalls_json: dict[str, Any] | None = None
    binding_capex_civil: Decimal | None = Field(default=None, ge=0)
    binding_capex_grid: Decimal | None = Field(default=None, ge=0)
    binding_capex_solar_power: Decimal | None = Field(default=None, ge=0)
    apply_solar_capex_to_delta: bool = False
    currency_code: str = Field(default="KES", min_length=3, max_length=3)
    tss_status: TssStatus = TssStatus.SCHEDULED


class TechnicalSiteSurveyUpdate(BaseModel):
    survey_date: date | None = None
    kplc_transformer_id: str | None = Field(default=None, max_length=200)
    distance_to_3phase_m: int | None = Field(default=None, ge=0)
    transformer_headroom_kva: Decimal | None = Field(default=None, ge=0)
    soil_type: SoilType | None = None
    drainage_plan: str | None = None
    planned_charging_bays: int | None = Field(default=None, ge=0, le=500)
    planned_solar_kwp: Decimal | None = Field(default=None, ge=0)
    planned_bess_kwh: Decimal | None = Field(default=None, ge=0)
    ecosystem_stalls_json: dict[str, Any] | None = None
    binding_capex_civil: Decimal | None = Field(default=None, ge=0)
    binding_capex_grid: Decimal | None = Field(default=None, ge=0)
    binding_capex_solar_power: Decimal | None = Field(default=None, ge=0)
    apply_solar_capex_to_delta: bool = False
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    tss_status: TssStatus | None = None


class TechnicalSiteSurveyResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    candidate_id: uuid.UUID
    engineer_id: uuid.UUID | None
    survey_date: date | None
    kplc_transformer_id: str | None
    distance_to_3phase_m: int | None
    transformer_headroom_kva: Decimal | None
    soil_type: SoilType | None
    drainage_plan: str | None
    planned_charging_bays: int | None
    planned_solar_kwp: Decimal | None
    planned_bess_kwh: Decimal | None
    ecosystem_stalls_json: dict[str, Any] | None
    binding_capex_civil: Decimal | None
    binding_capex_grid: Decimal | None
    binding_capex_solar_power: Decimal | None
    currency_code: str
    tss_status: TssStatus
    approved_by: uuid.UUID | None
    approved_at: datetime | None
    cost_delta_breakdown: CostDeltaBreakdownOut | None = None


# ---------------------------------------------------------------------------
# Contracts & Leases
# ---------------------------------------------------------------------------


class ContractLeaseCreate(BaseModel):
    landlord_org_id: uuid.UUID | None = None
    contract_type: ContractType
    status: ContractStatus = ContractStatus.DRAFT
    ardhisasa_title_verified: bool = False
    title_search_date: date | None = None
    monthly_base_rent: Decimal | None = Field(default=None, ge=0)
    revenue_share_pct: Decimal | None = Field(default=None, ge=0, le=100)
    security_deposit: Decimal | None = Field(default=None, ge=0)
    currency_code: str = Field(default="KES", min_length=3, max_length=3)
    term_months: int | None = Field(default=None, ge=1, le=600)
    rent_free_grace_months: int = Field(default=0, ge=0, le=36)
    escalation_pct: Decimal | None = Field(default=None, ge=0, le=100)
    escalation_interval_months: int | None = Field(default=None, ge=1, le=120)
    has_permit_escape_clause: bool = False
    permits_subletting_ecosystem: bool = False
    has_equipment_removal_right: bool = False
    signed_date: date | None = None
    commencement_date: date | None = None
    expiry_date: date | None = None
    document_media_id: uuid.UUID | None = None


class ContractLeaseUpdate(BaseModel):
    landlord_org_id: uuid.UUID | None = None
    contract_type: ContractType | None = None
    status: ContractStatus | None = None
    ardhisasa_title_verified: bool | None = None
    title_search_date: date | None = None
    monthly_base_rent: Decimal | None = Field(default=None, ge=0)
    revenue_share_pct: Decimal | None = Field(default=None, ge=0, le=100)
    security_deposit: Decimal | None = Field(default=None, ge=0)
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    term_months: int | None = Field(default=None, ge=1, le=600)
    rent_free_grace_months: int | None = Field(default=None, ge=0, le=36)
    escalation_pct: Decimal | None = Field(default=None, ge=0, le=100)
    escalation_interval_months: int | None = Field(default=None, ge=1, le=120)
    has_permit_escape_clause: bool | None = None
    permits_subletting_ecosystem: bool | None = None
    has_equipment_removal_right: bool | None = None
    signed_date: date | None = None
    commencement_date: date | None = None
    expiry_date: date | None = None
    document_media_id: uuid.UUID | None = None


class ContractLeaseResponse(BaseModel):
    id: uuid.UUID
    candidate_id: uuid.UUID
    landlord_org_id: uuid.UUID | None
    landlord_org_name: str | None = None
    landlord_kyc_status: KycStatus | None = None
    contract_type: ContractType
    status: ContractStatus
    ardhisasa_title_verified: bool
    title_search_date: date | None
    monthly_base_rent: Decimal | None
    revenue_share_pct: Decimal | None
    security_deposit: Decimal | None
    currency_code: str
    term_months: int | None
    rent_free_grace_months: int | None
    escalation_pct: Decimal | None
    escalation_interval_months: int | None
    has_permit_escape_clause: bool
    permits_subletting_ecosystem: bool
    has_equipment_removal_right: bool
    signed_date: date | None
    commencement_date: date | None
    expiry_date: date | None
    document_media_id: uuid.UUID | None
    clause_warnings: list[str] = Field(default_factory=list)
    cost_delta_breakdown: CostDeltaBreakdownOut | None = None


# ---------------------------------------------------------------------------
# Permits & Utility (DSO) Tasks
# ---------------------------------------------------------------------------


class PermitUtilityTaskCreate(BaseModel):
    category: PermitCategory
    authority_name: str = Field(min_length=1, max_length=200)
    reference_number: str | None = Field(default=None, max_length=200)
    status: PermitStatus = PermitStatus.NOT_STARTED
    is_mandatory_for_ntp: bool = True
    quoted_fee_amount: Decimal | None = Field(default=None, ge=0)
    currency_code: str = Field(default="KES", min_length=3, max_length=3)
    submitted_at: date | None = None
    due_or_expiry_date: date | None = None
    approved_at: date | None = None
    owner_user_id: uuid.UUID | None = None
    blocker_notes: str | None = None
    certificate_media_id: uuid.UUID | None = None


class PermitUtilityTaskUpdate(BaseModel):
    category: PermitCategory | None = None
    authority_name: str | None = Field(default=None, min_length=1, max_length=200)
    reference_number: str | None = Field(default=None, max_length=200)
    status: PermitStatus | None = None
    is_mandatory_for_ntp: bool | None = None
    quoted_fee_amount: Decimal | None = Field(default=None, ge=0)
    currency_code: str | None = Field(default=None, min_length=3, max_length=3)
    submitted_at: date | None = None
    due_or_expiry_date: date | None = None
    approved_at: date | None = None
    owner_user_id: uuid.UUID | None = None
    blocker_notes: str | None = None
    certificate_media_id: uuid.UUID | None = None


class PermitUtilityTaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    candidate_id: uuid.UUID
    category: PermitCategory
    authority_name: str
    reference_number: str | None
    status: PermitStatus
    is_mandatory_for_ntp: bool
    quoted_fee_amount: Decimal | None
    currency_code: str
    submitted_at: date | None
    due_or_expiry_date: date | None
    approved_at: date | None
    owner_user_id: uuid.UUID | None
    blocker_notes: str | None
    certificate_media_id: uuid.UUID | None


class ProvisionChecklistResponse(BaseModel):
    candidate_id: uuid.UUID
    created_count: int
    skipped_count: int
    created_categories: list[PermitCategory]
    permits: list[PermitUtilityTaskResponse]


# ---------------------------------------------------------------------------
# Stage 4B NTP Readiness & Immutable Inventory Handoff
# ---------------------------------------------------------------------------


class HandoffGateCheckItem(BaseModel):
    key: str
    label: str
    passed: bool
    detail: str


class SiblingCandidateOut(BaseModel):
    id: uuid.UUID
    candidate_code: str
    name: str
    stage: CandidateStage
    decision_tier: str


class HandoffReadinessResponse(BaseModel):
    candidate_id: uuid.UUID
    candidate_code: str
    current_stage: CandidateStage
    ready_for_ntp: bool
    already_graduated: bool
    suggested_inventory_site_id: str
    checks: list[HandoffGateCheckItem]
    gate_failures: list[str]
    mandatory_permits_total: int
    mandatory_permits_approved: int
    sibling_candidates: list[SiblingCandidateOut]


class GraduateNtpRequest(BaseModel):
    inventory_site_id: str | None = Field(default=None, min_length=4, max_length=64)
    move_siblings_to_reserve: bool = True
    notes: str | None = None
    sync_status: HandoffSyncStatus = HandoffSyncStatus.EXPORTED_MANUAL


class InventoryHandoffSnapshotResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    candidate_id: uuid.UUID
    inventory_site_id: str
    ntp_issued_by: uuid.UUID | None
    ntp_issued_at: datetime
    snapshot_payload: dict[str, Any]
    sync_status: HandoffSyncStatus
    synced_at: datetime | None


class GraduateNtpResponse(BaseModel):
    candidate_id: uuid.UUID
    candidate_code: str
    inventory_site_id: str
    previous_stage: CandidateStage
    current_stage: CandidateStage
    ring_status: str
    siblings_moved_to_reserve: list[str]
    snapshot: InventoryHandoffSnapshotResponse
