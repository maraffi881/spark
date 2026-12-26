from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, require_roles
from app.db import get_db
from app.models.enums import (
    CandidateStage,
    PermitCategory,
    PermitStatus,
    UserRole,
)
from app.models.site_planner import (
    PermitUtilityTask,
    SearchRing,
    SiteCandidate,
    SiteMedia,
    User,
)
from app.schemas.phase4 import (
    PermitUtilityTaskCreate,
    PermitUtilityTaskResponse,
    PermitUtilityTaskUpdate,
    ProvisionChecklistResponse,
)
from app.services.audit import record_audit_log
from app.services.security import assert_candidate_access, assert_candidate_mutable

router = APIRouter(prefix="/api/v1/candidates/{candidate_id}/permits", tags=["permits"])

PERMIT_WRITERS = (
    UserRole.ADMIN,
    UserRole.LEGAL,
    UserRole.ACQUISITION_MGR,
    UserRole.ENGINEER,
)

KENYA_STARTER_ORDER: list[tuple[PermitCategory, str]] = [
    (PermitCategory.DSO_GRID_INTERCONNECTION, "KPLC"),
    (PermitCategory.ENERGY_REGULATOR_EPRA, "EPRA"),
    (PermitCategory.ENVIRONMENTAL_NEMA, "NEMA"),
    (PermitCategory.COUNTY_ZONING_CHANGE_OF_USER, "{county}"),
    (PermitCategory.COUNTY_BUILDING_CANOPY, "{county}"),
    (PermitCategory.COUNTY_SBP, "{county}"),
    (PermitCategory.PUBLIC_HEALTH_CAFE_SHOWER, "{county} Public Health"),
    (PermitCategory.FIRE_SAFETY_BATTERY, "{county} Fire Dept"),
]

_PERMIT_SORT_INDEX = {cat: idx for idx, (cat, _) in enumerate(KENYA_STARTER_ORDER)}


def _county_authority(city_county: str | None) -> str:
    city = (city_county or "Nairobi").strip()
    if city.lower() == "nairobi":
        return "Nairobi City County"
    if "county" in city.lower():
        return city
    return f"{city} County"


def _permit_snapshot(p: PermitUtilityTask) -> dict[str, Any]:
    return {
        "category": p.category.value,
        "authority_name": p.authority_name,
        "reference_number": p.reference_number,
        "status": p.status.value,
        "is_mandatory_for_ntp": p.is_mandatory_for_ntp,
        "quoted_fee_amount": float(p.quoted_fee_amount)
        if p.quoted_fee_amount is not None
        else None,
        "due_or_expiry_date": p.due_or_expiry_date.isoformat() if p.due_or_expiry_date else None,
        "approved_at": p.approved_at.isoformat() if p.approved_at else None,
        "blocker_notes": p.blocker_notes,
        "certificate_media_id": str(p.certificate_media_id) if p.certificate_media_id else None,
    }


async def _get_candidate_or_404(db: AsyncSession, candidate_id: uuid.UUID) -> SiteCandidate:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    return candidate


async def _validate_certificate_media(
    db: AsyncSession, candidate_id: uuid.UUID, media_id: uuid.UUID | None
) -> None:
    if media_id is None:
        return
    media = await db.get(SiteMedia, media_id)
    if media is None or media.candidate_id != candidate_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Referenced certificate document was not found on this candidate",
        )


def _sort_permits(rows: list[PermitUtilityTask]) -> list[PermitUtilityTask]:
    return sorted(
        rows,
        key=lambda r: (_PERMIT_SORT_INDEX.get(r.category, 99), r.authority_name, str(r.id)),
    )


@router.get("", response_model=list[PermitUtilityTaskResponse])
async def list_candidate_permits(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[PermitUtilityTaskResponse]:
    candidate = await _get_candidate_or_404(db, candidate_id)
    await assert_candidate_access(db, candidate, current_user)
    rows = list(
        (
            await db.execute(
                select(PermitUtilityTask).where(PermitUtilityTask.candidate_id == candidate_id)
            )
        ).scalars().all()
    )
    return [PermitUtilityTaskResponse.model_validate(r) for r in _sort_permits(rows)]


@router.post(
    "/provision-kenya-checklist",
    response_model=ProvisionChecklistResponse,
    status_code=status.HTTP_201_CREATED,
)
async def provision_kenya_starter_checklist(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*PERMIT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> ProvisionChecklistResponse:
    """Idempotently create the Kenya starter regulatory & DSO permit checklist."""
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="provision permits on")
    ring = await db.get(SearchRing, candidate.search_ring_id)
    county = _county_authority(ring.city_county if ring else "Nairobi")

    existing_rows = list(
        (
            await db.execute(
                select(PermitUtilityTask).where(PermitUtilityTask.candidate_id == candidate_id)
            )
        ).scalars().all()
    )
    existing_categories = {r.category for r in existing_rows}

    created_cats: list[PermitCategory] = []
    for category, authority_template in KENYA_STARTER_ORDER:
        if category in existing_categories:
            continue
        authority = authority_template.format(county=county)
        row = PermitUtilityTask(
            candidate_id=candidate_id,
            category=category,
            authority_name=authority,
            status=PermitStatus.NOT_STARTED,
            is_mandatory_for_ntp=True,
            currency_code=candidate.currency_code or "KES",
            owner_user_id=current_user.id,
        )
        db.add(row)
        existing_rows.append(row)
        created_cats.append(category)

    await db.flush()
    if created_cats:
        await record_audit_log(
            db,
            entity_type="site_candidate",
            entity_id=candidate_id,
            action="PERMITS_CHECKLIST_PROVISIONED",
            actor_user_id=current_user.id,
            after={
                "created_count": len(created_cats),
                "created_categories": [c.value for c in created_cats],
                "authority_county": county,
            },
        )
    await db.commit()

    ordered = _sort_permits(existing_rows)
    return ProvisionChecklistResponse(
        candidate_id=candidate_id,
        created_count=len(created_cats),
        skipped_count=len(KENYA_STARTER_ORDER) - len(created_cats),
        created_categories=created_cats,
        permits=[PermitUtilityTaskResponse.model_validate(r) for r in ordered],
    )


@router.post("", response_model=PermitUtilityTaskResponse, status_code=status.HTTP_201_CREATED)
async def create_candidate_permit(
    candidate_id: uuid.UUID,
    body: PermitUtilityTaskCreate,
    current_user: User = Depends(require_roles(*PERMIT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> PermitUtilityTaskResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="add permits to")
    await _validate_certificate_media(db, candidate_id, body.certificate_media_id)

    approved_at = body.approved_at
    if body.status == PermitStatus.APPROVED and approved_at is None:
        approved_at = date.today()
    submitted_at = body.submitted_at
    if body.status == PermitStatus.SUBMITTED and submitted_at is None:
        submitted_at = date.today()

    permit = PermitUtilityTask(
        candidate_id=candidate_id,
        category=body.category,
        authority_name=body.authority_name.strip(),
        reference_number=body.reference_number.strip() if body.reference_number else None,
        status=body.status,
        is_mandatory_for_ntp=body.is_mandatory_for_ntp,
        quoted_fee_amount=body.quoted_fee_amount,
        currency_code=body.currency_code.upper(),
        submitted_at=submitted_at,
        due_or_expiry_date=body.due_or_expiry_date,
        approved_at=approved_at,
        owner_user_id=body.owner_user_id or current_user.id,
        blocker_notes=body.blocker_notes,
        certificate_media_id=body.certificate_media_id,
    )
    db.add(permit)
    await db.flush()

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="PERMIT_CREATED",
        actor_user_id=current_user.id,
        after={"permit_id": str(permit.id), **_permit_snapshot(permit)},
    )
    await db.commit()
    await db.refresh(permit)
    return PermitUtilityTaskResponse.model_validate(permit)


@router.patch("/{permit_id}", response_model=PermitUtilityTaskResponse)
async def update_candidate_permit(
    candidate_id: uuid.UUID,
    permit_id: uuid.UUID,
    body: PermitUtilityTaskUpdate,
    current_user: User = Depends(require_roles(*PERMIT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> PermitUtilityTaskResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update permits on")
    permit = await db.get(PermitUtilityTask, permit_id)
    if permit is None or permit.candidate_id != candidate_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Permit task not found")

    before = _permit_snapshot(permit)
    updates = body.model_dump(exclude_unset=True)

    if "certificate_media_id" in updates:
        await _validate_certificate_media(db, candidate_id, updates["certificate_media_id"])
    if "currency_code" in updates and updates["currency_code"] is not None:
        updates["currency_code"] = updates["currency_code"].upper()
    if "authority_name" in updates and updates["authority_name"] is not None:
        updates["authority_name"] = updates["authority_name"].strip()

    for field, value in updates.items():
        setattr(permit, field, value)

    if permit.status == PermitStatus.APPROVED and permit.approved_at is None:
        permit.approved_at = date.today()
    elif permit.status == PermitStatus.SUBMITTED and permit.submitted_at is None:
        permit.submitted_at = date.today()
    elif "status" in updates and permit.status != PermitStatus.APPROVED and "approved_at" not in updates:
        permit.approved_at = None

    await db.flush()
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="PERMIT_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after={"permit_id": str(permit.id), **_permit_snapshot(permit)},
    )
    await db.commit()
    await db.refresh(permit)
    return PermitUtilityTaskResponse.model_validate(permit)


@router.delete("/{permit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_candidate_permit(
    candidate_id: uuid.UUID,
    permit_id: uuid.UUID,
    current_user: User = Depends(require_roles(*PERMIT_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    candidate = await _get_candidate_or_404(db, candidate_id)
    if candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete permits from a candidate graduated to operational inventory",
        )
    permit = await db.get(PermitUtilityTask, permit_id)
    if permit is None or permit.candidate_id != candidate_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Permit task not found")

    before = _permit_snapshot(permit)
    await db.delete(permit)
    await db.flush()
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="PERMIT_DELETED",
        actor_user_id=current_user.id,
        before={"permit_id": str(permit_id), **before},
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
