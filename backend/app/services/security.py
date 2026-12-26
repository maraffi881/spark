from __future__ import annotations

import copy
import re
import uuid
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import Select, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import CandidateStage, OrganizationType, UserRole
from app.models.site_planner import (
    ScoutSubmission,
    SearchRing,
    SiteCandidate,
    User,
)
from app.schemas.domain import AuditLogOut, OrganizationResponse, SiteCandidateResponse
from app.schemas.phase4 import ContractLeaseResponse
from app.schemas.phase5 import ScoutSubmissionResponse

MASKED_LANDLORD_LABEL = "Masked (Investor View)"

LANDLORD_ORG_TYPES = {
    OrganizationType.LANDLORD_INDIVIDUAL,
    OrganizationType.LANDLORD_CORPORATE,
}

PII_AUDIT_KEYS = frozenset(
    {
        "primary_contact_name",
        "primary_phone_e164",
        "primary_email",
        "tax_or_reg_id",
        "landlord_name",
        "landlord_phone",
        "parcel_lr_number",
        "issued_by_email",
        "phone_e164",
        "email",
    }
)

_PHONE_PATTERN = re.compile(
    r"(?:\+?254[\s-]?[71]\d{2}[\s-]?\d{3}[\s-]?\d{3}|0[71]\d{2}[\s-]?\d{3}[\s-]?\d{3})"
)

NON_SCOUT_READERS = (
    UserRole.ADMIN,
    UserRole.ACQUISITION_MGR,
    UserRole.ENGINEER,
    UserRole.LEGAL,
    UserRole.VIEWER,
)


def escape_like_pattern(raw: str) -> str:
    """Escape SQL LIKE/ILIKE metacharacters so user input cannot inject wildcard DoS."""
    return raw.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


# ---------------------------------------------------------------------------
# FIELD_SCOUT Isolation Helpers
# ---------------------------------------------------------------------------


def apply_scout_candidate_filter(
    stmt: Select[Any], user: User
) -> Select[Any]:
    """Restrict FIELD_SCOUT queries to candidates they scouted, submitted to, or inside rings they own."""
    if user.role != UserRole.FIELD_SCOUT:
        return stmt

    has_submission = exists(
        select(ScoutSubmission.id).where(
            ScoutSubmission.candidate_id == SiteCandidate.id,
            ScoutSubmission.submitted_by == user.id,
        )
    )
    owns_ring = exists(
        select(SearchRing.id).where(
            SearchRing.id == SiteCandidate.search_ring_id,
            SearchRing.owner_user_id == user.id,
        )
    )
    return stmt.where(
        or_(
            SiteCandidate.scouted_by == user.id,
            has_submission,
            owns_ring,
        )
    )


async def is_candidate_accessible_to_user(
    db: AsyncSession, candidate: SiteCandidate, user: User
) -> bool:
    if user.role != UserRole.FIELD_SCOUT:
        return True
    if candidate.scouted_by == user.id:
        return True
    ring = await db.get(SearchRing, candidate.search_ring_id)
    if ring is not None and ring.owner_user_id == user.id:
        return True
    sub_id = await db.scalar(
        select(ScoutSubmission.id)
        .where(
            ScoutSubmission.candidate_id == candidate.id,
            ScoutSubmission.submitted_by == user.id,
        )
        .limit(1)
    )
    return sub_id is not None


async def assert_candidate_access(
    db: AsyncSession, candidate: SiteCandidate, user: User
) -> None:
    if not await is_candidate_accessible_to_user(db, candidate, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                "FIELD_SCOUT users may only access candidates they scouted "
                "or inside Search Rings assigned to them."
            ),
        )


def assert_candidate_mutable(candidate: SiteCandidate, *, action: str = "modify") -> None:
    """Protect graduated operational sites from post-NTP mutation drift."""
    if candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot {action} candidate '{candidate.candidate_code}' after it has "
                "graduated to operational inventory (immutable NTP snapshot)."
            ),
        )


# ---------------------------------------------------------------------------
# Server-Side VIEWER PII Masking
# ---------------------------------------------------------------------------


def mask_organization_for_viewer(
    org: OrganizationResponse, user: User
) -> OrganizationResponse:
    if user.role != UserRole.VIEWER:
        return org
    is_landlord = org.org_type in LANDLORD_ORG_TYPES
    return org.model_copy(
        update={
            "name": MASKED_LANDLORD_LABEL if is_landlord else org.name,
            "primary_contact_name": None,
            "primary_phone_e164": None,
            "primary_email": None,
            "tax_or_reg_id": None,
            "notes": None if is_landlord else org.notes,
        }
    )


def mask_candidate_for_viewer(
    cand: SiteCandidateResponse, user: User
) -> SiteCandidateResponse:
    if user.role != UserRole.VIEWER:
        return cand
    return cand.model_copy(update={"parcel_lr_number": None})


def mask_contract_for_viewer(
    contract: ContractLeaseResponse, user: User
) -> ContractLeaseResponse:
    if user.role != UserRole.VIEWER:
        return contract
    return contract.model_copy(
        update={
            "landlord_org_name": MASKED_LANDLORD_LABEL
            if contract.landlord_org_name
            else None,
        }
    )


def mask_handoff_payload_for_viewer(
    payload: dict[str, Any], user: User
) -> dict[str, Any]:
    if user.role != UserRole.VIEWER:
        return payload
    masked = copy.deepcopy(payload)
    masked["pii_masked"] = True
    if isinstance(masked.get("landlord"), dict):
        masked["landlord"] = {
            **masked["landlord"],
            "name": MASKED_LANDLORD_LABEL,
            "tax_or_reg_id": None,
            "primary_contact_name": None,
            "primary_phone_e164": None,
            "primary_email": None,
        }
    if isinstance(masked.get("candidate"), dict):
        masked["candidate"]["parcel_lr_number"] = None
    if isinstance(masked.get("ntp"), dict):
        masked["ntp"]["issued_by_email"] = None
    return masked


def _redact_dict_pii(obj: Any) -> Any:
    if isinstance(obj, dict):
        cleaned: dict[str, Any] = {}
        for k, v in obj.items():
            if k in PII_AUDIT_KEYS:
                cleaned[k] = "[REDACTED]" if v is not None else None
            else:
                cleaned[k] = _redact_dict_pii(v)
        return cleaned
    if isinstance(obj, list):
        return [_redact_dict_pii(item) for item in obj]
    if isinstance(obj, str):
        return _PHONE_PATTERN.sub("[REDACTED_PHONE]", obj)
    return obj


def mask_submission_for_viewer(
    sub: ScoutSubmissionResponse, user: User
) -> ScoutSubmissionResponse:
    if user.role != UserRole.VIEWER:
        return sub
    masked_ai = (
        _redact_dict_pii(sub.ai_extracted_payload)
        if sub.ai_extracted_payload is not None
        else None
    )
    masked_transcript = (
        _PHONE_PATTERN.sub("[REDACTED_PHONE]", sub.voice_transcript)
        if sub.voice_transcript
        else None
    )
    return sub.model_copy(
        update={
            "voice_transcript": masked_transcript,
            "ai_extracted_payload": masked_ai,
        }
    )


def mask_audit_log_for_viewer(
    entry: AuditLogOut, user: User
) -> AuditLogOut:
    if user.role != UserRole.VIEWER:
        return entry
    return entry.model_copy(
        update={
            "before_json": _redact_dict_pii(entry.before_json)
            if entry.before_json is not None
            else None,
            "after_json": _redact_dict_pii(entry.after_json)
            if entry.after_json is not None
            else None,
        }
    )


async def get_scout_visible_entity_ids(
    db: AsyncSession, user_id: uuid.UUID
) -> tuple[set[uuid.UUID], set[uuid.UUID]]:
    """Return (candidate_ids, ring_ids) accessible to a FIELD_SCOUT."""
    owned_ring_ids = set(
        (
            await db.execute(
                select(SearchRing.id).where(SearchRing.owner_user_id == user_id)
            )
        )
        .scalars()
        .all()
    )
    sub_cand_ids = set(
        (
            await db.execute(
                select(ScoutSubmission.candidate_id).where(
                    ScoutSubmission.submitted_by == user_id,
                    ScoutSubmission.candidate_id.is_not(None),
                )
            )
        )
        .scalars()
        .all()
    )
    scouted_cand_ids = set(
        (
            await db.execute(
                select(SiteCandidate.id).where(
                    or_(
                        SiteCandidate.scouted_by == user_id,
                        SiteCandidate.search_ring_id.in_(owned_ring_ids)
                        if owned_ring_ids
                        else False,
                    )
                )
            )
        )
        .scalars()
        .all()
    )
    visible_cands = {cid for cid in (scouted_cand_ids | sub_cand_ids) if cid is not None}
    return visible_cands, owned_ring_ids
