from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Any

from pydantic import BaseModel, Field

from app.models.enums import (
    MediaTag,
    SubmissionChannel,
    SubmissionReviewStatus,
)
from app.schemas.domain import GraveyardProximityHitOut, SiteCandidateResponse
from app.schemas.phase4 import SiteMediaResponse


class ScoutPhotoMetadataIn(BaseModel):
    media_tag: MediaTag
    captured_at: datetime | None = None
    exif_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    exif_lng: float | None = Field(default=None, ge=-180.0, le=180.0)


class ScoutSubmissionCreatePayload(BaseModel):
    client_local_id: uuid.UUID
    search_ring_id: uuid.UUID | None = None
    candidate_id: uuid.UUID | None = None
    name: str | None = Field(default=None, max_length=200)
    address_description: str | None = None
    lat: float = Field(ge=-90.0, le=90.0)
    lng: float = Field(ge=-180.0, le=180.0)
    gps_accuracy_m: Decimal | None = Field(default=None, ge=0, le=50000)
    captured_offline_at: datetime | None = None
    channel: SubmissionChannel = SubmissionChannel.MOBILE_PWA

    # Optional quick structured scout fields
    landlord_name: str | None = Field(default=None, max_length=200)
    landlord_phone: str | None = Field(default=None, max_length=60)
    asking_rent_kes: Decimal | None = Field(default=None, ge=0)
    estimated_sqm: Decimal | None = Field(default=None, ge=0)
    quick_notes: str | None = None
    knockout_flags: dict[str, bool] = Field(default_factory=dict)
    transcript_hint: str | None = None

    # Metadata aligned with uploaded photos list
    photo_metadata: list[ScoutPhotoMetadataIn] = Field(default_factory=list)


class ScoutSubmissionResponse(BaseModel):
    id: uuid.UUID
    client_local_id: uuid.UUID
    candidate_id: uuid.UUID | None
    candidate_code: str | None = None
    candidate_name: str | None = None
    channel: SubmissionChannel
    submitted_by: uuid.UUID
    submitted_by_name: str | None = None
    lat: float | None = None
    lng: float | None = None
    gps_accuracy_m: Decimal | None = None
    captured_offline_at: datetime | None = None
    voice_note_url: str | None = None
    voice_media_id: uuid.UUID | None = None
    voice_transcript: str | None = None
    ai_extracted_payload: dict[str, Any] | None = None
    missing_items: list[str] = Field(default_factory=list)
    review_status: SubmissionReviewStatus
    synced_at: datetime
    created_at: datetime
    media: list[SiteMediaResponse] = Field(default_factory=list)


class ScoutSubmissionIngestResponse(BaseModel):
    idempotent_replay: bool
    submission: ScoutSubmissionResponse
    candidate: SiteCandidateResponse
    graveyard_warnings: list[GraveyardProximityHitOut] = Field(default_factory=list)


class ApplyAiDraftRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    address_description: str | None = None
    landlord_name: str | None = Field(default=None, max_length=200)
    landlord_phone: str | None = Field(default=None, max_length=60)
    asking_rent_kes: Decimal | None = Field(default=None, ge=0)
    estimated_sqm: Decimal | None = Field(default=None, ge=0)
    observations: str | None = None
    risk_flags: list[str] = Field(default_factory=list)
    apply_risk_flags_to_knockouts: bool = False
    advance_to_knockout_review: bool = False


class ApplyAiDraftResponse(BaseModel):
    submission: ScoutSubmissionResponse
    candidate: SiteCandidateResponse
    landlord_org_id: uuid.UUID | None = None
    landlord_org_created: bool = False
    knockouts_flagged: list[str] = Field(default_factory=list)


class UpdateSubmissionStatusRequest(BaseModel):
    review_status: SubmissionReviewStatus
