from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import AlertSeverity, AlertStatus, AlertType

# ---------------------------------------------------------------------------
# Phase 6 Part 1: 1-Page Executive Candidate Comparison Memo
# ---------------------------------------------------------------------------


class ComparisonMemoRequest(BaseModel):
    candidate_ids: list[uuid.UUID] | None = Field(
        default=None,
        description=(
            "Optional list of 2–5 candidate IDs inside this Search Ring to compare. "
            "When omitted, selects the top 5 active candidates ranked by score."
        ),
    )


class MemoCategoryBreakdown(BaseModel):
    category_code: str
    category_label: str
    earned_points: float
    max_weight: float
    attainment_pct: float


class MemoCandidateSummary(BaseModel):
    candidate_id: uuid.UUID
    candidate_code: str
    name: str
    stage: str
    knockout_status: str
    decision_tier: str
    score_type: str  # "FINAL" | "PROVISIONAL" | "UNSCORED"
    effective_score: float | None
    completeness_pct: float
    cost_delta_3yr_local: float
    cost_delta_3yr_usd: float
    currency_code: str
    cost_vs_lowest_local: float
    cost_vs_lowest_usd: float
    rent_source: str
    monthly_base_rent: float | None
    rent_free_grace_months: int
    escalation_pct: float | None
    usable_area_sqm: float | None
    strengths: list[str]
    weaknesses: list[str]
    categories: list[MemoCategoryBreakdown]
    tss_summary: dict[str, Any]
    kplc_summary: dict[str, Any]
    lease_risks: list[str]
    ardhisasa_title_verified: bool
    landlord_kyc_status: str | None
    landlord_name: str | None


class ComparisonMemoResponse(BaseModel):
    search_ring_id: uuid.UUID
    ring_code: str
    ring_name: str
    city_county: str
    rubric_version: str | None
    generated_at: datetime
    provider: str  # "gemini" | "template_fallback"
    model: str | None = None
    fallback_reason: str | None = None
    recommended_candidate_id: uuid.UUID | None
    recommended_candidate_code: str | None
    runner_up_candidate_code: str | None
    pii_masked: bool = False
    memo_markdown: str
    candidates: list[MemoCandidateSummary]


# ---------------------------------------------------------------------------
# Phase 6 Part 2: Pipeline Chaser & Due-Diligence Alerts
# ---------------------------------------------------------------------------


class AlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    dedup_key: str
    alert_type: AlertType
    severity: AlertSeverity
    status: AlertStatus
    entity_type: str
    entity_id: uuid.UUID
    title: str
    message: str
    metadata_json: dict[str, Any] | None = None
    due_date: date | None = None
    detected_at: datetime
    last_seen_at: datetime
    acknowledged_by: uuid.UUID | None = None
    acknowledged_at: datetime | None = None
    resolved_at: datetime | None = None
    email_sent_at: datetime | None = None


class AlertSummaryResponse(BaseModel):
    open_count: int
    acknowledged_count: int
    critical_open_count: int
    warning_open_count: int
    info_open_count: int
    by_type_open: dict[str, int]


class RunChaserRequest(BaseModel):
    send_email: bool = False
    dry_run: bool = False
    stalled_days: int | None = Field(default=None, ge=1, le=365)
    permit_expiry_days: int | None = Field(default=None, ge=1, le=180)
    ring_scouting_days: int | None = Field(default=None, ge=1, le=365)
    min_viable_candidates: int | None = Field(default=None, ge=1, le=10)


class RunChaserResponse(BaseModel):
    ran_at: datetime
    dry_run: bool
    thresholds: dict[str, int]
    total_detected: int
    created_count: int
    updated_count: int
    resolved_count: int
    by_type: dict[str, int]
    email_status: str  # "not_requested" | "skipped_unconfigured" | "sent" | "failed" | "skipped_dry_run" | "skipped_no_alerts"
    email_detail: str | None = None
    digest_subject: str | None = None
    digest_text: str | None = None
    alerts: list[AlertResponse]


class ChaserThresholdHint(BaseModel):
    stalled_days: int
    permit_expiry_days: int
    ring_scouting_days: int
    min_viable_candidates: int
    fx_rate: Decimal | None = None
