from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import LEGAL_WRITERS, require_roles
from app.db import get_db
from app.models.enums import KycStatus, OrganizationType
from app.models.site_planner import Organization, User
from app.schemas.domain import OrganizationCreate, OrganizationResponse, OrganizationUpdate
from app.services.audit import record_audit_log
from app.services.security import (
    NON_SCOUT_READERS,
    escape_like_pattern,
    mask_organization_for_viewer,
)

router = APIRouter(prefix="/api/v1/organizations", tags=["organizations"])


def _org_snapshot(org: Organization) -> dict:
    return {
        "name": org.name,
        "org_type": org.org_type.value,
        "country_code": org.country_code,
        "primary_contact_name": org.primary_contact_name,
        "primary_phone_e164": org.primary_phone_e164,
        "primary_email": org.primary_email,
        "tax_or_reg_id": org.tax_or_reg_id,
        "kyc_status": org.kyc_status.value,
        "notes": org.notes,
    }


@router.get("", response_model=list[OrganizationResponse])
async def list_organizations(
    org_type: OrganizationType | None = Query(default=None),
    kyc_status: KycStatus | None = Query(default=None),
    country_code: str | None = Query(default=None, min_length=2, max_length=2),
    q: str | None = Query(default=None, description="Case-insensitive name filter"),
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> list[OrganizationResponse]:
    stmt = select(Organization).order_by(Organization.name.asc())
    if org_type is not None:
        stmt = stmt.where(Organization.org_type == org_type)
    if kyc_status is not None:
        stmt = stmt.where(Organization.kyc_status == kyc_status)
    if country_code is not None:
        stmt = stmt.where(Organization.country_code == country_code.upper())
    if q:
        safe_q = escape_like_pattern(q.strip())
        stmt = stmt.where(Organization.name.ilike(f"%{safe_q}%", escape="\\"))
    rows = (await db.execute(stmt)).scalars().all()
    return [
        mask_organization_for_viewer(OrganizationResponse.model_validate(o), current_user)
        for o in rows
    ]


@router.get("/{org_id}", response_model=OrganizationResponse)
async def get_organization(
    org_id: uuid.UUID,
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> OrganizationResponse:
    org = await db.get(Organization, org_id)
    if org is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
    return mask_organization_for_viewer(OrganizationResponse.model_validate(org), current_user)


@router.post("", response_model=OrganizationResponse, status_code=status.HTTP_201_CREATED)
async def create_organization(
    body: OrganizationCreate,
    current_user: User = Depends(require_roles(*LEGAL_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> OrganizationResponse:
    org = Organization(**body.model_dump())
    db.add(org)
    await db.flush()

    await record_audit_log(
        db,
        entity_type="organization",
        entity_id=org.id,
        action="ORGANIZATION_CREATED",
        actor_user_id=current_user.id,
        after=_org_snapshot(org),
    )
    await db.commit()
    await db.refresh(org)
    return OrganizationResponse.model_validate(org)


@router.patch("/{org_id}", response_model=OrganizationResponse)
async def update_organization(
    org_id: uuid.UUID,
    body: OrganizationUpdate,
    current_user: User = Depends(require_roles(*LEGAL_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> OrganizationResponse:
    org = await db.get(Organization, org_id)
    if org is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")

    before = _org_snapshot(org)
    updates = body.model_dump(exclude_unset=True)
    for field, value in updates.items():
        setattr(org, field, value)
    await db.flush()

    await record_audit_log(
        db,
        entity_type="organization",
        entity_id=org.id,
        action="ORGANIZATION_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after=_org_snapshot(org),
    )
    await db.commit()
    await db.refresh(org)
    return OrganizationResponse.model_validate(org)
