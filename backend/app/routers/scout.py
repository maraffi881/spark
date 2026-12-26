from __future__ import annotations

import json
import logging
import string
import uuid
from datetime import UTC, datetime
from decimal import Decimal

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    status,
)
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile as StarletteUploadFile

from app.auth import ALL_AUTHENTICATED, PIPELINE_WRITERS, SCOUT_SUBMITTERS, require_roles
from app.config import get_settings
from app.db import AppMode, get_app_mode, get_db
from app.models.enums import (
    AuditActorType,
    CandidateStage,
    DecisionTier,
    KnockoutCheckResult,
    KnockoutRuleCode,
    KnockoutStatus,
    KycStatus,
    MediaTag,
    OrganizationType,
    SubmissionReviewStatus,
    UserRole,
)
from app.models.site_planner import (
    KnockoutCheck,
    Organization,
    ScoutSubmission,
    SearchRing,
    SiteCandidate,
    SiteMedia,
    User,
)
from app.routers.candidates import (
    _candidate_snapshot,
    _ensure_all_knockout_rows,
    _hits_to_enrichment_dicts,
    _serialize_candidate,
    _to_graveyard_out,
)
from app.routers.media import (
    _local_size_if_available,
    _resolve_and_validate_mime,
    _sanitize_filename,
    _serialize_media,
    validate_file_magic_bytes,
)
from app.schemas.phase5 import (
    ApplyAiDraftRequest,
    ApplyAiDraftResponse,
    ScoutPhotoMetadataIn,
    ScoutSubmissionCreatePayload,
    ScoutSubmissionIngestResponse,
    ScoutSubmissionResponse,
    UpdateSubmissionStatusRequest,
)
from app.services.audit import record_audit_log
from app.services.enrichment import run_background_enrichment
from app.services.rate_limit import rate_limit_user
from app.services.scoring import get_active_rubric, recalculate_candidate_cost_delta
from app.services.security import (
    assert_candidate_access,
    assert_candidate_mutable,
    mask_submission_for_viewer,
)
from app.services.spatial import check_graveyard_proximity, extract_lng_lat, wkt_point
from app.services.stage_gate import ALL_KNOCKOUT_RULES, compute_knockout_status
from app.services.voice_ai import extract_voice_submission, normalize_kenyan_phone
from app.storage import StorageBackend, StorageError, get_storage_backend

router = APIRouter(tags=["scout"])
logger = logging.getLogger(__name__)

REQUIRED_SCOUT_PHOTO_TAGS: tuple[MediaTag, ...] = (
    MediaTag.STREET_ACCESS,
    MediaTag.LOT_INTERIOR,
    MediaTag.SKY_VIEW_SHADING,
    MediaTag.TRANSFORMER_POLE,
    MediaTag.NEIGHBORS,
)

KNOCKOUT_RULE_BY_CODE = {rule.value: rule for rule in ALL_KNOCKOUT_RULES}


async def _find_nearest_search_ring(
    db: AsyncSession, *, lng: float, lat: float
) -> SearchRing | None:
    row = (
        await db.execute(
            text(
                """
                SELECT r.id
                FROM site_planner.search_rings r
                WHERE r.status IN ('APPROVED', 'SCOUTING', 'PROPOSED', 'SITE_LOCKED')
                ORDER BY ST_Distance(
                    r.center_point,
                    ST_SetSRID(ST_MakePoint(:lng, :lat), 4326)::geography
                ) ASC
                LIMIT 1
                """
            ),
            {"lng": lng, "lat": lat},
        )
    ).first()
    if row is None:
        return None
    return await db.get(SearchRing, row[0])


async def _generate_next_candidate_code(db: AsyncSession, ring: SearchRing) -> str:
    prefix = f"{ring.ring_code}-"
    existing_codes = set(
        (
            await db.execute(
                select(SiteCandidate.candidate_code).where(
                    SiteCandidate.candidate_code.like(f"{prefix}%")
                )
            )
        )
        .scalars()
        .all()
    )
    for letter in string.ascii_uppercase:
        code = f"{prefix}{letter}"
        if code not in existing_codes:
            return code
    for idx in range(1, 1000):
        code = f"{prefix}S{idx:02d}"
        if code not in existing_codes:
            return code
    return f"{prefix}{uuid.uuid4().hex[:6].upper()}"


async def _serialize_submission(
    db: AsyncSession,
    submission: ScoutSubmission,
    storage: StorageBackend,
    *,
    candidate: SiteCandidate | None = None,
) -> ScoutSubmissionResponse:
    cand = candidate
    if cand is None and submission.candidate_id is not None:
        cand = await db.get(SiteCandidate, submission.candidate_id)

    submitter = await db.get(User, submission.submitted_by)
    media_rows = (
        await db.execute(
            select(SiteMedia)
            .where(SiteMedia.submission_id == submission.id)
            .order_by(SiteMedia.created_at.asc())
        )
    ).scalars().all()

    voice_media_id: uuid.UUID | None = None
    serialized_media = []
    for row in media_rows:
        if (submission.voice_note_url and row.storage_key == submission.voice_note_url) or (
            voice_media_id is None and row.mime_type.startswith("audio/")
        ):
            voice_media_id = row.id
        serialized_media.append(
            _serialize_media(row, size_bytes=_local_size_if_available(storage, row.storage_key))
        )

    lng, lat = extract_lng_lat(submission.raw_gps_point)
    return ScoutSubmissionResponse(
        id=submission.id,
        client_local_id=submission.client_local_id,
        candidate_id=submission.candidate_id,
        candidate_code=cand.candidate_code if cand else None,
        candidate_name=cand.name if cand else None,
        channel=submission.channel,
        submitted_by=submission.submitted_by,
        submitted_by_name=submitter.full_name if submitter else None,
        lat=lat,
        lng=lng,
        gps_accuracy_m=submission.gps_accuracy_m,
        captured_offline_at=submission.captured_offline_at,
        voice_note_url=submission.voice_note_url,
        voice_media_id=voice_media_id,
        voice_transcript=submission.voice_transcript,
        ai_extracted_payload=submission.ai_extracted_payload,
        missing_items=list(submission.missing_items or []),
        review_status=submission.review_status,
        synced_at=submission.synced_at,
        created_at=submission.created_at,
        media=serialized_media,
    )


async def _parse_submission_request(
    request: Request,
) -> tuple[
    ScoutSubmissionCreatePayload,
    list[tuple[StarletteUploadFile, ScoutPhotoMetadataIn]],
    StarletteUploadFile | None,
]:
    content_type = (request.headers.get("content-type") or "").lower()
    if "application/json" in content_type:
        try:
            raw_body = await request.json()
            payload = ScoutSubmissionCreatePayload.model_validate(raw_body)
        except (ValueError, ValidationError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Invalid JSON payload: {exc}",
            ) from exc
        return payload, [], None

    if "multipart/form-data" in content_type:
        form = await request.form()
        raw_payload = form.get("payload")
        if not raw_payload or not isinstance(raw_payload, str):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Multipart submission requires a JSON 'payload' form field",
            )
        try:
            payload = ScoutSubmissionCreatePayload.model_validate(json.loads(raw_payload))
        except (ValueError, ValidationError) as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Invalid 'payload' JSON: {exc}",
            ) from exc

        raw_photos = [
            item for item in form.getlist("photos") if isinstance(item, StarletteUploadFile)
        ]
        raw_photo_tags = [str(t) for t in form.getlist("photo_tags") if isinstance(t, str)]

        paired_photos: list[tuple[StarletteUploadFile, ScoutPhotoMetadataIn]] = []
        for idx, upload in enumerate(raw_photos):
            if idx < len(payload.photo_metadata):
                meta = payload.photo_metadata[idx]
            elif idx < len(raw_photo_tags):
                try:
                    tag = MediaTag(raw_photo_tags[idx])
                except ValueError:
                    tag = MediaTag.OTHER
                meta = ScoutPhotoMetadataIn(media_tag=tag)
            else:
                meta = ScoutPhotoMetadataIn(media_tag=MediaTag.OTHER)
            paired_photos.append((upload, meta))

        raw_voice = form.get("voice_note")
        voice_upload = raw_voice if isinstance(raw_voice, StarletteUploadFile) else None
        return payload, paired_photos, voice_upload

    raise HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        detail="Expected application/json or multipart/form-data",
    )


async def _store_upload_bytes(
    *,
    upload: StarletteUploadFile,
    storage: StorageBackend,
    storage_key_prefix: str,
    max_bytes: int,
) -> tuple[str, str, str, bytes]:
    safe_name = _sanitize_filename(upload.filename)
    mime_type = _resolve_and_validate_mime(safe_name, upload.content_type)
    data = await upload.read(max_bytes + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded file '{safe_name}' is empty",
        )
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"File '{safe_name}' exceeds maximum upload limit",
        )
    validate_file_magic_bytes(data, mime_type, safe_name)
    key = f"{storage_key_prefix}/{safe_name}"
    try:
        stored_key = await storage.put(key, data, content_type=mime_type)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to persist file '{safe_name}': {exc}",
        ) from exc
    return stored_key, mime_type, safe_name, data


@router.post(
    "/api/v1/scout/submissions",
    response_model=ScoutSubmissionIngestResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[
        Depends(
            rate_limit_user(
                bucket="scout_submission_ai",
                limit_setting="scout_submit_rate_limit_requests",
            )
        )
    ],
)
async def create_scout_submission(
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_roles(*SCOUT_SUBMITTERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
    mode: AppMode = Depends(get_app_mode),
) -> ScoutSubmissionIngestResponse:
    """Idempotent offline-first Mobile PWA submission intake keyed on (submitted_by, client_local_id)."""
    payload, paired_photos, voice_upload = await _parse_submission_request(request)
    settings = get_settings()

    if len(paired_photos) > settings.scout_max_photos_per_submission:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                f"Too many photos in a single submission "
                f"(max {settings.scout_max_photos_per_submission})."
            ),
        )

    # 1. Serialize concurrent retries for the same (user, client_local_id) via PostgreSQL advisory lock
    lock_key = f"scout:{current_user.id}:{payload.client_local_id}"
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"), {"lock_key": lock_key})

    # Idempotency check on (submitted_by, client_local_id)
    existing = await db.scalar(
        select(ScoutSubmission).where(
            ScoutSubmission.submitted_by == current_user.id,
            ScoutSubmission.client_local_id == payload.client_local_id,
        )
    )
    if existing is not None:
        cand = (
            await db.get(SiteCandidate, existing.candidate_id)
            if existing.candidate_id is not None
            else None
        )
        if cand is None:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Existing idempotent submission is missing linked candidate",
            )
        lng, lat = extract_lng_lat(cand.location_point)
        hits = (
            await check_graveyard_proximity(
                db,
                lng=lng,
                lat=lat,
                radius_meters=settings.graveyard_proximity_meters,
                exclude_candidate_id=cand.id,
            )
            if lng is not None and lat is not None
            else []
        )
        breakdown = await recalculate_candidate_cost_delta(db, cand, persist=False)
        response.status_code = status.HTTP_200_OK
        return ScoutSubmissionIngestResponse(
            idempotent_replay=True,
            submission=await _serialize_submission(db, existing, storage, candidate=cand),
            candidate=_serialize_candidate(cand, graveyard_warnings=hits, cost_delta=breakdown),
            graveyard_warnings=_to_graveyard_out(hits),
        )

    # 2. Resolve or create DRAFT_INTAKE candidate
    created_new_candidate = False
    if payload.candidate_id is not None:
        candidate = await db.get(SiteCandidate, payload.candidate_id)
        if candidate is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Target site candidate not found"
            )
        await assert_candidate_access(db, candidate, current_user)
        assert_candidate_mutable(candidate, action="attach scout submissions to")
        graveyard_hits = await check_graveyard_proximity(
            db,
            lng=payload.lng,
            lat=payload.lat,
            radius_meters=settings.graveyard_proximity_meters,
            exclude_candidate_id=candidate.id,
        )
    else:
        ring: SearchRing | None = None
        if payload.search_ring_id is not None:
            ring = await db.get(SearchRing, payload.search_ring_id)
            if ring is None:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND, detail="Search ring not found"
                )
        else:
            ring = await _find_nearest_search_ring(db, lng=payload.lng, lat=payload.lat)
            if ring is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="No search ring specified and no active search ring exists",
                )

        candidate_code = await _generate_next_candidate_code(db, ring)
        active_rubric = await get_active_rubric(db)
        graveyard_hits = await check_graveyard_proximity(
            db,
            lng=payload.lng,
            lat=payload.lat,
            radius_meters=settings.graveyard_proximity_meters,
        )

        site_label = (
            payload.name.strip()
            if payload.name and payload.name.strip()
            else f"Scout Pin ({payload.lat:.4f}, {payload.lng:.4f})"
        )
        candidate = SiteCandidate(
            candidate_code=candidate_code,
            search_ring_id=ring.id,
            name=site_label,
            location_point=wkt_point(payload.lng, payload.lat),
            address_description=(
                payload.address_description.strip()
                if payload.address_description and payload.address_description.strip()
                else None
            ),
            usable_area_sqm=payload.estimated_sqm,
            stage=CandidateStage.DRAFT_INTAKE,
            knockout_status=KnockoutStatus.PENDING,
            rubric_version_id=active_rubric.id if active_rubric else None,
            score_completeness_pct=Decimal("0.00"),
            decision_tier=DecisionTier.UNSCORED,
            asking_rent_monthly=payload.asking_rent_kes,
            currency_code=ring.currency_code or "KES",
            auto_enrichment_json={
                "graveyard_hits_50m": _hits_to_enrichment_dicts(graveyard_hits),
            },
            scouted_by=current_user.id,
        )
        db.add(candidate)
        await db.flush()
        await _ensure_all_knockout_rows(db, candidate.id)
        created_new_candidate = True

    # 3. Create ScoutSubmission row
    submission_id = uuid.uuid4()
    now = datetime.now(UTC)
    submission = ScoutSubmission(
        id=submission_id,
        client_local_id=payload.client_local_id,
        candidate_id=candidate.id,
        channel=payload.channel,
        submitted_by=current_user.id,
        raw_gps_point=wkt_point(payload.lng, payload.lat),
        gps_accuracy_m=payload.gps_accuracy_m,
        captured_offline_at=payload.captured_offline_at or now,
        review_status=SubmissionReviewStatus.RAW,
        synced_at=now,
    )
    db.add(submission)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        replay = await db.scalar(
            select(ScoutSubmission).where(
                ScoutSubmission.submitted_by == current_user.id,
                ScoutSubmission.client_local_id == payload.client_local_id,
            )
        )
        if replay is None:
            raise
        cand = await db.get(SiteCandidate, replay.candidate_id)
        assert cand is not None
        breakdown = await recalculate_candidate_cost_delta(db, cand, persist=False)
        response.status_code = status.HTTP_200_OK
        return ScoutSubmissionIngestResponse(
            idempotent_replay=True,
            submission=await _serialize_submission(db, replay, storage, candidate=cand),
            candidate=_serialize_candidate(cand, cost_delta=breakdown),
            graveyard_warnings=[],
        )

    # 4. Persist uploaded photos & voice note via StorageBackend (with total payload cap)
    uploaded_photo_tags: set[MediaTag] = set()
    total_uploaded_bytes = 0
    for upload, meta in paired_photos:
        media_id = uuid.uuid4()
        stored_key, mime_type, _safe_name, photo_bytes = await _store_upload_bytes(
            upload=upload,
            storage=storage,
            storage_key_prefix=f"candidates/{candidate.id}/scout/{submission.id}/{media_id}",
            max_bytes=settings.media_max_upload_bytes,
        )
        total_uploaded_bytes += len(photo_bytes)
        if total_uploaded_bytes > settings.scout_max_total_upload_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=(
                    "Total submission upload size exceeds maximum allowed budget of "
                    f"{settings.scout_max_total_upload_bytes // (1024 * 1024)} MB."
                ),
            )
        photo_lat = meta.exif_lat if meta.exif_lat is not None else payload.lat
        photo_lng = meta.exif_lng if meta.exif_lng is not None else payload.lng
        media_row = SiteMedia(
            id=media_id,
            candidate_id=candidate.id,
            submission_id=submission.id,
            media_tag=meta.media_tag,
            storage_key=stored_key,
            mime_type=mime_type,
            exif_gps_point=wkt_point(photo_lng, photo_lat),
            captured_at=meta.captured_at or payload.captured_offline_at or now,
            uploaded_by=current_user.id,
        )
        db.add(media_row)
        uploaded_photo_tags.add(meta.media_tag)

    audio_bytes: bytes | None = None
    audio_mime_type: str | None = None
    if voice_upload is not None:
        voice_media_id = uuid.uuid4()
        stored_key, mime_type, _safe_name, audio_bytes = await _store_upload_bytes(
            upload=voice_upload,
            storage=storage,
            storage_key_prefix=f"candidates/{candidate.id}/scout/{submission.id}/voice_{voice_media_id}",
            max_bytes=settings.media_max_upload_bytes,
        )
        total_uploaded_bytes += len(audio_bytes)
        if total_uploaded_bytes > settings.scout_max_total_upload_bytes:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=(
                    "Total submission upload size exceeds maximum allowed budget of "
                    f"{settings.scout_max_total_upload_bytes // (1024 * 1024)} MB."
                ),
            )
        audio_mime_type = mime_type
        submission.voice_note_url = stored_key
        voice_media_row = SiteMedia(
            id=voice_media_id,
            candidate_id=candidate.id,
            submission_id=submission.id,
            media_tag=MediaTag.OTHER,
            storage_key=stored_key,
            mime_type=mime_type,
            exif_gps_point=wkt_point(payload.lng, payload.lat),
            captured_at=payload.captured_offline_at or now,
            uploaded_by=current_user.id,
        )
        db.add(voice_media_row)

    # 5. Compute missing_items checklist
    missing_items = [
        tag.value for tag in REQUIRED_SCOUT_PHOTO_TAGS if tag not in uploaded_photo_tags
    ]
    if payload.gps_accuracy_m is not None and payload.gps_accuracy_m > Decimal(50):
        missing_items.append("GPS_ACCURACY_GT_50M")
    if voice_upload is None and not payload.quick_notes and not payload.transcript_hint:
        missing_items.append("VOICE_NOTE_MISSING")
    submission.missing_items = missing_items

    # 6. Voice-to-Field AI Extraction (Gemini or clean stub fallback)
    quick_fields = {
        "landlord_name": payload.landlord_name,
        "landlord_phone": normalize_kenyan_phone(payload.landlord_phone),
        "asking_rent_kes": float(payload.asking_rent_kes)
        if payload.asking_rent_kes is not None
        else None,
        "estimated_sqm": float(payload.estimated_sqm)
        if payload.estimated_sqm is not None
        else None,
        "knockout_flags": payload.knockout_flags,
    }
    ai_result = await extract_voice_submission(
        audio_bytes=audio_bytes,
        audio_mime_type=audio_mime_type,
        quick_notes=payload.quick_notes,
        quick_fields=quick_fields,
        transcript_hint=payload.transcript_hint,
        site_name=candidate.name,
        settings=settings,
    )
    submission.voice_transcript = ai_result.transcript or None
    extracted_payload = ai_result.to_payload_dict()
    extracted_payload["scout_quick_fields"] = quick_fields
    submission.ai_extracted_payload = extracted_payload

    # Populate missing numeric estimates on freshly created draft candidate if extracted
    if created_new_candidate:
        if candidate.asking_rent_monthly is None and ai_result.asking_rent_kes is not None:
            candidate.asking_rent_monthly = Decimal(str(round(ai_result.asking_rent_kes, 2)))
        if candidate.usable_area_sqm is None and ai_result.estimated_sqm is not None:
            candidate.usable_area_sqm = Decimal(str(round(ai_result.estimated_sqm, 2)))

    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await db.flush()
    await db.refresh(candidate)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="SCOUT_SUBMISSION_SYNCED",
        actor_user_id=current_user.id,
        after={
            "submission_id": str(submission.id),
            "client_local_id": str(submission.client_local_id),
            "channel": submission.channel.value,
            "created_new_candidate": created_new_candidate,
            "photos_uploaded": len(paired_photos),
            "has_voice_note": voice_upload is not None,
            "ai_provider": ai_result.provider,
            "missing_items": missing_items,
            **_candidate_snapshot(candidate),
        },
    )
    await db.commit()
    await db.refresh(submission)
    await db.refresh(candidate)

    # 7. Trigger background GIS Auto-Enrichment (PVGIS + OSM Overpass + PostGIS)
    background_tasks.add_task(run_background_enrichment, candidate.id, mode)

    return ScoutSubmissionIngestResponse(
        idempotent_replay=False,
        submission=await _serialize_submission(db, submission, storage, candidate=candidate),
        candidate=_serialize_candidate(
            candidate, graveyard_warnings=graveyard_hits, cost_delta=breakdown
        ),
        graveyard_warnings=_to_graveyard_out(graveyard_hits),
    )


@router.get("/api/v1/scout/submissions", response_model=list[ScoutSubmissionResponse])
async def list_scout_submissions(
    candidate_id: uuid.UUID | None = Query(default=None),
    review_status: SubmissionReviewStatus | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> list[ScoutSubmissionResponse]:
    stmt = select(ScoutSubmission).order_by(ScoutSubmission.created_at.desc()).limit(limit)
    if current_user.role == UserRole.FIELD_SCOUT:
        stmt = stmt.where(ScoutSubmission.submitted_by == current_user.id)
    if candidate_id is not None:
        stmt = stmt.where(ScoutSubmission.candidate_id == candidate_id)
    if review_status is not None:
        stmt = stmt.where(ScoutSubmission.review_status == review_status)

    rows = (await db.execute(stmt)).scalars().all()
    return [
        mask_submission_for_viewer(await _serialize_submission(db, row, storage), current_user)
        for row in rows
    ]


@router.get(
    "/api/v1/candidates/{candidate_id}/submissions",
    response_model=list[ScoutSubmissionResponse],
)
async def list_candidate_submissions(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> list[ScoutSubmissionResponse]:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    await assert_candidate_access(db, candidate, current_user)
    stmt = (
        select(ScoutSubmission)
        .where(ScoutSubmission.candidate_id == candidate_id)
        .order_by(ScoutSubmission.created_at.desc())
    )
    if current_user.role == UserRole.FIELD_SCOUT:
        stmt = stmt.where(ScoutSubmission.submitted_by == current_user.id)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        mask_submission_for_viewer(
            await _serialize_submission(db, row, storage, candidate=candidate),
            current_user,
        )
        for row in rows
    ]


@router.post(
    "/api/v1/scout/submissions/{submission_id}/reprocess-ai",
    response_model=ScoutSubmissionResponse,
    dependencies=[
        Depends(
            rate_limit_user(
                bucket="ai_voice_reprocess",
                limit_setting="ai_rate_limit_requests",
            )
        )
    ],
)
async def reprocess_submission_ai(
    submission_id: uuid.UUID,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> ScoutSubmissionResponse:
    submission = await db.get(ScoutSubmission, submission_id)
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Scout submission not found"
        )
    cand = (
        await db.get(SiteCandidate, submission.candidate_id)
        if submission.candidate_id is not None
        else None
    )

    audio_bytes: bytes | None = None
    audio_mime: str | None = None
    if submission.voice_note_url:
        try:
            audio_bytes = await storage.get(submission.voice_note_url)
            voice_media = await db.scalar(
                select(SiteMedia).where(
                    SiteMedia.submission_id == submission.id,
                    SiteMedia.storage_key == submission.voice_note_url,
                )
            )
            audio_mime = voice_media.mime_type if voice_media else "audio/webm"
        except FileNotFoundError:
            audio_bytes = None

    existing_payload = dict(submission.ai_extracted_payload or {})
    quick_fields = existing_payload.get("scout_quick_fields")
    result = await extract_voice_submission(
        audio_bytes=audio_bytes,
        audio_mime_type=audio_mime,
        transcript_hint=submission.voice_transcript,
        quick_fields=quick_fields if isinstance(quick_fields, dict) else None,
        site_name=cand.name if cand else None,
    )
    submission.voice_transcript = result.transcript or submission.voice_transcript
    new_payload = result.to_payload_dict()
    if isinstance(quick_fields, dict):
        new_payload["scout_quick_fields"] = quick_fields
    submission.ai_extracted_payload = new_payload
    await db.flush()

    if submission.candidate_id is not None:
        await record_audit_log(
            db,
            entity_type="site_candidate",
            entity_id=submission.candidate_id,
            action="SCOUT_AI_REPROCESSED",
            actor_user_id=current_user.id,
            actor_type=AuditActorType.AI_AGENT,
            after={"submission_id": str(submission.id), "provider": result.provider},
        )
    await db.commit()
    await db.refresh(submission)
    return await _serialize_submission(db, submission, storage, candidate=cand)


@router.post(
    "/api/v1/scout/submissions/{submission_id}/apply-ai-draft",
    response_model=ApplyAiDraftResponse,
)
async def apply_ai_draft(
    submission_id: uuid.UUID,
    body: ApplyAiDraftRequest,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> ApplyAiDraftResponse:
    """1-click Acquisition Manager review & apply of extracted Voice AI draft fields to the Candidate."""
    submission = await db.get(ScoutSubmission, submission_id)
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Scout submission not found"
        )
    if submission.candidate_id is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Scout submission is not linked to a site candidate",
        )

    candidate = await db.get(SiteCandidate, submission.candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Linked site candidate not found"
        )

    before = _candidate_snapshot(candidate)
    ai = dict(submission.ai_extracted_payload or {})

    # Resolve values: explicit manager override > AI extracted value
    landlord_name = (
        body.landlord_name.strip()
        if body.landlord_name is not None and body.landlord_name.strip()
        else (str(ai["landlord_name"]).strip() if ai.get("landlord_name") else None)
    )
    landlord_phone = normalize_kenyan_phone(
        body.landlord_phone
        if body.landlord_phone is not None
        else (str(ai["landlord_phone"]) if ai.get("landlord_phone") else None)
    )
    asking_rent = (
        body.asking_rent_kes
        if body.asking_rent_kes is not None
        else (
            Decimal(str(ai["asking_rent_kes"]))
            if ai.get("asking_rent_kes") is not None
            else None
        )
    )
    estimated_sqm = (
        body.estimated_sqm
        if body.estimated_sqm is not None
        else (
            Decimal(str(ai["estimated_sqm"]))
            if ai.get("estimated_sqm") is not None
            else None
        )
    )
    observations = (
        body.observations.strip()
        if body.observations is not None and body.observations.strip()
        else (str(ai["observations"]).strip() if ai.get("observations") else None)
    )
    risk_flags = body.risk_flags if body.risk_flags else list(ai.get("risk_flags") or [])

    if body.name:
        candidate.name = body.name.strip()
    if body.address_description is not None:
        candidate.address_description = body.address_description.strip() or None
    elif observations and not candidate.address_description:
        candidate.address_description = observations[:300]

    if asking_rent is not None:
        candidate.asking_rent_monthly = asking_rent
    if estimated_sqm is not None:
        candidate.usable_area_sqm = estimated_sqm

    # Link or create Landlord Organization if landlord_name present
    landlord_org_id: uuid.UUID | None = candidate.landlord_org_id
    landlord_org_created = False
    if landlord_name:
        existing_org = await db.scalar(
            select(Organization).where(func.lower(Organization.name) == landlord_name.lower())
        )
        if existing_org is not None:
            if landlord_phone and not existing_org.primary_phone_e164:
                existing_org.primary_phone_e164 = landlord_phone
            candidate.landlord_org_id = existing_org.id
            landlord_org_id = existing_org.id
        else:
            new_org = Organization(
                name=landlord_name,
                org_type=OrganizationType.LANDLORD_INDIVIDUAL,
                country_code="KE",
                primary_contact_name=landlord_name,
                primary_phone_e164=landlord_phone,
                kyc_status=KycStatus.UNVERIFIED,
                notes=f"Created from Scout AI draft ({candidate.candidate_code})",
            )
            db.add(new_org)
            await db.flush()
            await record_audit_log(
                db,
                entity_type="organization",
                entity_id=new_org.id,
                action="ORGANIZATION_CREATED",
                actor_user_id=current_user.id,
                after={
                    "name": new_org.name,
                    "org_type": new_org.org_type.value,
                    "kyc_status": new_org.kyc_status.value,
                    "source": f"scout_submission:{submission.id}",
                },
            )
            candidate.landlord_org_id = new_org.id
            landlord_org_id = new_org.id
            landlord_org_created = True

    # Optionally apply recognized risk flags to Stage 0 knockouts
    knockouts_flagged: list[str] = []
    if body.apply_risk_flags_to_knockouts and risk_flags:
        ko_rows = await _ensure_all_knockout_rows(db, candidate.id)
        by_rule = {row.rule_code: row for row in ko_rows}
        now = datetime.now(UTC)
        for flag in risk_flags:
            rule: KnockoutRuleCode | None = KNOCKOUT_RULE_BY_CODE.get(str(flag).upper())
            if rule is not None and rule in by_rule:
                row: KnockoutCheck = by_rule[rule]
                row.result = KnockoutCheckResult.FAIL
                row.evidence_note = (
                    f"Flagged from Scout Voice AI draft: {observations or flag}"
                )[:500]
                row.checked_by = current_user.id
                row.checked_at = now
                knockouts_flagged.append(rule.value)
        if knockouts_flagged:
            candidate.knockout_status = compute_knockout_status(list(by_rule.values()))

    if body.advance_to_knockout_review and candidate.stage == CandidateStage.DRAFT_INTAKE:
        candidate.stage = CandidateStage.KNOCKOUT_REVIEW

    # Mark submission verified & record applied snapshot
    ai["applied_by"] = str(current_user.id)
    ai["applied_at"] = datetime.now(UTC).isoformat()
    ai["applied_values"] = {
        "landlord_name": landlord_name,
        "landlord_phone": landlord_phone,
        "asking_rent_kes": float(asking_rent) if asking_rent is not None else None,
        "estimated_sqm": float(estimated_sqm) if estimated_sqm is not None else None,
        "observations": observations,
        "risk_flags": risk_flags,
    }
    submission.ai_extracted_payload = ai
    submission.review_status = SubmissionReviewStatus.VERIFIED

    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await db.flush()
    await db.refresh(candidate)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="SCOUT_AI_DRAFT_APPLIED",
        actor_user_id=current_user.id,
        before=before,
        after={
            **_candidate_snapshot(candidate),
            "submission_id": str(submission.id),
            "landlord_org_id": str(landlord_org_id) if landlord_org_id else None,
            "landlord_org_created": landlord_org_created,
            "knockouts_flagged": knockouts_flagged,
        },
    )
    await db.commit()
    await db.refresh(candidate)
    await db.refresh(submission)

    return ApplyAiDraftResponse(
        submission=await _serialize_submission(db, submission, storage, candidate=candidate),
        candidate=_serialize_candidate(candidate, cost_delta=breakdown),
        landlord_org_id=landlord_org_id,
        landlord_org_created=landlord_org_created,
        knockouts_flagged=knockouts_flagged,
    )


@router.patch(
    "/api/v1/scout/submissions/{submission_id}/status",
    response_model=ScoutSubmissionResponse,
)
async def update_submission_status(
    submission_id: uuid.UUID,
    body: UpdateSubmissionStatusRequest,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> ScoutSubmissionResponse:
    submission = await db.get(ScoutSubmission, submission_id)
    if submission is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Scout submission not found"
        )
    before = {"review_status": submission.review_status.value}
    submission.review_status = body.review_status
    await db.flush()
    if submission.candidate_id is not None:
        await record_audit_log(
            db,
            entity_type="site_candidate",
            entity_id=submission.candidate_id,
            action="SCOUT_SUBMISSION_STATUS_UPDATED",
            actor_user_id=current_user.id,
            before=before,
            after={"submission_id": str(submission.id), "review_status": body.review_status.value},
        )
    await db.commit()
    await db.refresh(submission)
    return await _serialize_submission(db, submission, storage)
