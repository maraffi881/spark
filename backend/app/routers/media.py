from __future__ import annotations

import logging
import mimetypes
import re
import uuid
from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, require_roles
from app.config import get_settings
from app.db import get_db
from app.models.enums import CandidateStage, MediaTag, UserRole
from app.models.site_planner import (
    ContractLease,
    PermitUtilityTask,
    SiteCandidate,
    SiteMedia,
    User,
)
from app.schemas.phase4 import SiteMediaResponse
from app.services.audit import record_audit_log
from app.services.handoff import media_filename_from_key
from app.services.security import assert_candidate_access, assert_candidate_mutable
from app.services.spatial import extract_lng_lat, wkt_point
from app.storage import StorageBackend, StorageError, get_storage_backend

router = APIRouter(tags=["media"])
logger = logging.getLogger(__name__)

MEDIA_UPLOADERS = (
    UserRole.ADMIN,
    UserRole.ACQUISITION_MGR,
    UserRole.FIELD_SCOUT,
    UserRole.ENGINEER,
    UserRole.LEGAL,
)
MEDIA_DELETERS = (
    UserRole.ADMIN,
    UserRole.ACQUISITION_MGR,
    UserRole.ENGINEER,
    UserRole.LEGAL,
)

ALLOWED_MIME_TYPES: set[str] = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/heic",
    "image/heif",
    "application/pdf",
    "application/dxf",
    "image/vnd.dxf",
    "image/x-dxf",
    "image/vnd.dwg",
    "application/acad",
    "application/dwg",
    "application/x-dwg",
    "text/plain",
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/ogg",
    "audio/wav",
}

ALLOWED_CAD_EXTENSIONS = {".dxf", ".dwg"}
DISALLOWED_EXTENSIONS = {
    ".html",
    ".htm",
    ".xhtml",
    ".svg",
    ".js",
    ".mjs",
    ".cjs",
    ".exe",
    ".dll",
    ".sh",
    ".bash",
    ".zsh",
    ".bat",
    ".cmd",
    ".ps1",
    ".php",
    ".phtml",
    ".py",
    ".rb",
    ".pl",
    ".jsp",
    ".asp",
    ".aspx",
}
ALLOWED_DOC_IMAGE_EXTENSIONS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".heic": "image/heic",
    ".heif": "image/heif",
    ".pdf": "application/pdf",
    ".dxf": "application/dxf",
    ".dwg": "application/dwg",
    ".txt": "text/plain",
    ".webm": "audio/webm",
    ".m4a": "audio/mp4",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".wav": "audio/wav",
}

INLINE_SAFE_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
    "text/plain",
    "audio/webm",
    "audio/mp4",
    "audio/mpeg",
    "audio/ogg",
    "audio/wav",
}


def _sanitize_filename(original: str | None) -> str:
    raw = Path(original or "upload.bin").name.strip()
    raw = re.sub(r"[^A-Za-z0-9._-]+", "_", raw)
    raw = raw.strip("._")
    if not raw:
        raw = "upload.bin"
    return raw[:140]


def _resolve_and_validate_mime(filename: str, declared_content_type: str | None) -> str:
    ext = Path(filename).suffix.lower()
    if ext in DISALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Disallowed file extension '{ext}' for file '{filename}'.",
        )
    declared = (declared_content_type or "").split(";", 1)[0].strip().lower()

    if declared in ALLOWED_MIME_TYPES:
        return declared

    # Browsers often label .dwg / .dxf or PDFs as application/octet-stream
    if declared in ("", "application/octet-stream"):
        if ext in ALLOWED_DOC_IMAGE_EXTENSIONS:
            return ALLOWED_DOC_IMAGE_EXTENSIONS[ext]
        guessed, _ = mimetypes.guess_type(filename)
        if guessed and guessed.lower() in ALLOWED_MIME_TYPES:
            return guessed.lower()
        if ext in ALLOWED_CAD_EXTENSIONS:
            return f"application/{ext.lstrip('.')}"

    raise HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        detail=(
            f"Unsupported media type '{declared or 'unknown'}' for file '{filename}'. "
            "Allowed: JPEG, PNG, WebP, HEIC, PDF, DXF, DWG, audio notes, or plain text."
        ),
    )


def validate_file_magic_bytes(data: bytes, mime_type: str, filename: str) -> None:
    """Verify uploaded file content matches its validated MIME type (blocks MIME spoofing)."""
    head = data[:32]
    # Unconditionally block common executable headers & inline script payloads
    if head.startswith((b"MZ", b"\x7fELF", b"\xca\xfe\xba\xbe", b"#!/")):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Executable binary payload rejected for file '{filename}'.",
        )

    if mime_type == "image/jpeg":
        if not head.startswith(b"\xff\xd8\xff"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match JPEG magic bytes.",
            )
    elif mime_type == "image/png":
        if not head.startswith(b"\x89PNG\r\n\x1a\n"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match PNG magic bytes.",
            )
    elif mime_type == "image/webp":
        if not (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WEBP"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match WebP magic bytes.",
            )
    elif mime_type in ("image/heic", "image/heif", "audio/mp4"):
        if not (len(head) >= 8 and head[4:8] == b"ftyp"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match ISO BMFF (HEIC/MP4) signature.",
            )
    elif mime_type == "application/pdf":
        if not head.lstrip().startswith(b"%PDF-"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match PDF signature (%PDF-).",
            )
    elif mime_type == "audio/webm":
        if not head.startswith(b"\x1a\x45\xdf\xa3"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match WebM/EBML signature.",
            )
    elif mime_type == "audio/ogg":
        if not head.startswith(b"OggS"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match Ogg signature.",
            )
    elif mime_type == "audio/wav":
        if not (len(head) >= 12 and head[:4] == b"RIFF" and head[8:12] == b"WAVE"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match WAV signature.",
            )
    elif mime_type == "audio/mpeg":
        is_mp3 = head.startswith(b"ID3") or (
            len(head) >= 2 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0
        )
        if not is_mp3:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match MP3/MPEG audio signature.",
            )
    elif mime_type in ("image/vnd.dwg", "application/acad", "application/dwg", "application/x-dwg"):
        if not head.startswith(b"AC10"):
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"File '{filename}' content does not match AutoCAD DWG signature.",
            )
    elif mime_type in ("text/plain", "application/dxf", "image/vnd.dxf", "image/x-dxf"):
        if b"\x00" in data[:4096]:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"Binary null bytes rejected for text/DXF file '{filename}'.",
            )
        sample_lower = data[:4096].lower()
        if b"<script" in sample_lower or b"<!doctype html" in sample_lower or b"<html" in sample_lower:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=f"HTML/script markup rejected in uploaded file '{filename}'.",
            )


def _serialize_media(row: SiteMedia, *, size_bytes: int | None = None) -> SiteMediaResponse:
    lng, lat = extract_lng_lat(row.exif_gps_point)
    return SiteMediaResponse(
        id=row.id,
        candidate_id=row.candidate_id,
        submission_id=row.submission_id,
        media_tag=row.media_tag,
        filename=media_filename_from_key(row.storage_key),
        storage_key=row.storage_key,
        mime_type=row.mime_type,
        size_bytes=size_bytes,
        download_url=f"/api/v1/media/{row.id}",
        exif_lat=lat,
        exif_lng=lng,
        captured_at=row.captured_at,
        uploaded_by=row.uploaded_by,
        created_at=row.created_at,
    )


def _local_size_if_available(storage: StorageBackend, key: str) -> int | None:
    root_dir = getattr(storage, "root_dir", None)
    if root_dir is None:
        return None
    try:
        candidate = (Path(root_dir) / key.lstrip("/")).resolve()
        if candidate.is_file() and candidate.is_relative_to(Path(root_dir).resolve()):
            return candidate.stat().st_size
    except OSError:
        return None
    return None


@router.get("/api/v1/candidates/{candidate_id}/media", response_model=list[SiteMediaResponse])
async def list_candidate_media(
    candidate_id: uuid.UUID,
    media_tag: MediaTag | None = Query(default=None),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> list[SiteMediaResponse]:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    await assert_candidate_access(db, candidate, current_user)
    stmt = (
        select(SiteMedia)
        .where(SiteMedia.candidate_id == candidate_id)
        .order_by(SiteMedia.created_at.desc())
    )
    if media_tag is not None:
        stmt = stmt.where(SiteMedia.media_tag == media_tag)
    rows = (await db.execute(stmt)).scalars().all()
    return [
        _serialize_media(row, size_bytes=_local_size_if_available(storage, row.storage_key))
        for row in rows
    ]


@router.post(
    "/api/v1/candidates/{candidate_id}/media",
    response_model=SiteMediaResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_candidate_media(
    candidate_id: uuid.UUID,
    file: UploadFile = File(...),
    media_tag: MediaTag = Form(...),
    submission_id: uuid.UUID | None = Form(default=None),
    captured_at: datetime | None = Form(default=None),
    exif_lat: float | None = Form(default=None, ge=-90.0, le=90.0),
    exif_lng: float | None = Form(default=None, ge=-180.0, le=180.0),
    current_user: User = Depends(require_roles(*MEDIA_UPLOADERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> SiteMediaResponse:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    await assert_candidate_access(db, candidate, current_user)
    assert_candidate_mutable(candidate, action="upload documents to")
    if (exif_lat is None) != (exif_lng is None):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Both exif_lat and exif_lng must be provided together",
        )

    safe_name = _sanitize_filename(file.filename)
    mime_type = _resolve_and_validate_mime(safe_name, file.content_type)

    settings = get_settings()
    max_bytes = settings.media_max_upload_bytes
    data = await file.read(max_bytes + 1)
    if len(data) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty",
        )
    if len(data) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"File exceeds maximum upload limit of {max_bytes // (1024 * 1024)} MB",
        )
    validate_file_magic_bytes(data, mime_type, safe_name)

    media_id = uuid.uuid4()
    storage_key = f"candidates/{candidate_id}/{media_id}/{safe_name}"

    try:
        stored_key = await storage.put(storage_key, data, content_type=mime_type)
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to persist media file: {exc}",
        ) from exc

    row = SiteMedia(
        id=media_id,
        candidate_id=candidate_id,
        submission_id=submission_id,
        media_tag=media_tag,
        storage_key=stored_key,
        mime_type=mime_type,
        exif_gps_point=wkt_point(exif_lng, exif_lat) if exif_lat is not None else None,
        captured_at=captured_at,
        uploaded_by=current_user.id,
    )
    db.add(row)
    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="MEDIA_UPLOADED",
        actor_user_id=current_user.id,
        after={
            "media_id": str(row.id),
            "media_tag": row.media_tag.value,
            "filename": safe_name,
            "mime_type": mime_type,
            "size_bytes": len(data),
        },
    )
    await db.commit()
    await db.refresh(row)

    return _serialize_media(row, size_bytes=len(data))


@router.get("/api/v1/media/{media_id}")
async def download_media(
    media_id: uuid.UUID,
    download: bool = Query(default=False),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> Response:
    row = await db.get(SiteMedia, media_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media record not found")
    candidate = await db.get(SiteCandidate, row.candidate_id)
    if candidate is not None:
        await assert_candidate_access(db, candidate, current_user)

    try:
        data = await storage.get(row.storage_key)
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored media object is missing from storage backend",
        ) from exc
    except StorageError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to read media object: {exc}",
        ) from exc

    filename = media_filename_from_key(row.storage_key)
    disposition = "attachment" if (download or row.mime_type not in INLINE_SAFE_MIME_TYPES) else "inline"

    return Response(
        content=data,
        media_type=row.mime_type,
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Content-Length": str(len(data)),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, max-age=300",
        },
    )


@router.delete("/api/v1/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_media(
    media_id: uuid.UUID,
    current_user: User = Depends(require_roles(*MEDIA_DELETERS)),
    db: AsyncSession = Depends(get_db),
    storage: StorageBackend = Depends(get_storage_backend),
) -> Response:
    row = await db.get(SiteMedia, media_id)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media record not found")

    candidate = await db.get(SiteCandidate, row.candidate_id)
    if candidate is not None and candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete vaulted documents from a candidate graduated to operational inventory",
        )

    # Clear FK links from contracts or permits before removing media row
    linked_contracts = (
        await db.execute(
            select(ContractLease).where(ContractLease.document_media_id == media_id)
        )
    ).scalars().all()
    for c in linked_contracts:
        c.document_media_id = None

    linked_permits = (
        await db.execute(
            select(PermitUtilityTask).where(PermitUtilityTask.certificate_media_id == media_id)
        )
    ).scalars().all()
    for p in linked_permits:
        p.certificate_media_id = None

    before = {
        "media_id": str(row.id),
        "media_tag": row.media_tag.value,
        "filename": media_filename_from_key(row.storage_key),
        "storage_key": row.storage_key,
    }
    candidate_id = row.candidate_id
    storage_key = row.storage_key

    await db.delete(row)
    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="MEDIA_DELETED",
        actor_user_id=current_user.id,
        before=before,
    )
    await db.commit()

    # Best-effort blob removal after DB commit
    try:
        await storage.delete(storage_key)
    except (OSError, StorageError) as exc:
        logger.warning("Failed to delete media blob %s: %s", storage_key, exc)

    return Response(status_code=status.HTTP_204_NO_CONTENT)
