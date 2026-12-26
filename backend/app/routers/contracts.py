from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import LEGAL_WRITERS, require_roles
from app.db import get_db
from app.models.enums import CandidateStage
from app.models.site_planner import (
    ContractLease,
    Organization,
    SiteCandidate,
    SiteMedia,
    User,
)
from app.schemas.domain import CostDeltaBreakdownOut
from app.schemas.phase4 import (
    ContractLeaseCreate,
    ContractLeaseResponse,
    ContractLeaseUpdate,
)
from app.services.audit import record_audit_log
from app.services.scoring import CostDeltaBreakdown, recalculate_candidate_cost_delta
from app.services.security import (
    NON_SCOUT_READERS,
    assert_candidate_mutable,
    mask_contract_for_viewer,
)

router = APIRouter(prefix="/api/v1/candidates/{candidate_id}/contracts", tags=["contracts"])


def compute_clause_warnings(contract: ContractLease) -> list[str]:
    warnings: list[str] = []
    if not contract.has_permit_escape_clause:
        warnings.append("MISSING_PERMIT_ESCAPE_CLAUSE")
    if not contract.permits_subletting_ecosystem:
        warnings.append("MISSING_ECOSYSTEM_SUBLETTING")
    if not contract.has_equipment_removal_right:
        warnings.append("MISSING_EQUIPMENT_REMOVAL_RIGHT")
    return warnings


def _to_cost_delta_out(b: CostDeltaBreakdown | None) -> CostDeltaBreakdownOut | None:
    if b is None:
        return None
    return CostDeltaBreakdownOut(
        currency_code=b.currency_code,
        extra_civil_capex=b.extra_civil_capex,
        grid_tiein_capex=b.grid_tiein_capex,
        solar_bess_delta_capex=b.solar_bess_delta_capex,
        rent_36m_local=b.rent_36m_local,
        rent_source=b.rent_source,
        monthly_base_rent=b.monthly_base_rent,
        rent_free_grace_months=b.rent_free_grace_months,
        escalation_pct=b.escalation_pct,
        escalation_interval_months=b.escalation_interval_months,
        cost_delta_3yr_local=b.cost_delta_3yr_local,
        cost_delta_3yr_usd=b.cost_delta_3yr_usd,
        fx_rate_to_usd=b.fx_rate_to_usd,
    )


def _contract_snapshot(c: ContractLease) -> dict[str, Any]:
    return {
        "contract_type": c.contract_type.value,
        "status": c.status.value,
        "ardhisasa_title_verified": c.ardhisasa_title_verified,
        "title_search_date": c.title_search_date.isoformat() if c.title_search_date else None,
        "monthly_base_rent": float(c.monthly_base_rent)
        if c.monthly_base_rent is not None
        else None,
        "rent_free_grace_months": c.rent_free_grace_months,
        "escalation_pct": float(c.escalation_pct) if c.escalation_pct is not None else None,
        "escalation_interval_months": c.escalation_interval_months,
        "has_permit_escape_clause": c.has_permit_escape_clause,
        "permits_subletting_ecosystem": c.permits_subletting_ecosystem,
        "has_equipment_removal_right": c.has_equipment_removal_right,
        "signed_date": c.signed_date.isoformat() if c.signed_date else None,
        "document_media_id": str(c.document_media_id) if c.document_media_id else None,
    }


def _serialize_contract(
    contract: ContractLease,
    *,
    landlord: Organization | None = None,
    breakdown: CostDeltaBreakdown | None = None,
) -> ContractLeaseResponse:
    return ContractLeaseResponse(
        id=contract.id,
        candidate_id=contract.candidate_id,
        landlord_org_id=contract.landlord_org_id,
        landlord_org_name=landlord.name if landlord else None,
        landlord_kyc_status=landlord.kyc_status if landlord else None,
        contract_type=contract.contract_type,
        status=contract.status,
        ardhisasa_title_verified=contract.ardhisasa_title_verified,
        title_search_date=contract.title_search_date,
        monthly_base_rent=contract.monthly_base_rent,
        revenue_share_pct=contract.revenue_share_pct,
        security_deposit=contract.security_deposit,
        currency_code=contract.currency_code,
        term_months=contract.term_months,
        rent_free_grace_months=contract.rent_free_grace_months,
        escalation_pct=contract.escalation_pct,
        escalation_interval_months=contract.escalation_interval_months,
        has_permit_escape_clause=contract.has_permit_escape_clause,
        permits_subletting_ecosystem=contract.permits_subletting_ecosystem,
        has_equipment_removal_right=contract.has_equipment_removal_right,
        signed_date=contract.signed_date,
        commencement_date=contract.commencement_date,
        expiry_date=contract.expiry_date,
        document_media_id=contract.document_media_id,
        clause_warnings=compute_clause_warnings(contract),
        cost_delta_breakdown=_to_cost_delta_out(breakdown),
    )


async def _get_candidate_or_404(db: AsyncSession, candidate_id: uuid.UUID) -> SiteCandidate:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    return candidate


async def _validate_media_belongs_to_candidate(
    db: AsyncSession, candidate_id: uuid.UUID, media_id: uuid.UUID | None
) -> None:
    if media_id is None:
        return
    media = await db.get(SiteMedia, media_id)
    if media is None or media.candidate_id != candidate_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Referenced document media was not found on this candidate",
        )


@router.get("", response_model=list[ContractLeaseResponse])
async def list_candidate_contracts(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> list[ContractLeaseResponse]:
    candidate = await _get_candidate_or_404(db, candidate_id)
    rows = (
        await db.execute(
            select(ContractLease).where(ContractLease.candidate_id == candidate_id)
        )
    ).scalars().all()
    org_ids = {r.landlord_org_id for r in rows if r.landlord_org_id is not None}
    orgs_by_id: dict[uuid.UUID, Organization] = {}
    if org_ids:
        orgs = (
            await db.execute(select(Organization).where(Organization.id.in_(org_ids)))
        ).scalars().all()
        orgs_by_id = {o.id: o for o in orgs}

    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=False)
    return [
        mask_contract_for_viewer(
            _serialize_contract(
                r,
                landlord=orgs_by_id.get(r.landlord_org_id) if r.landlord_org_id else None,
                breakdown=breakdown,
            ),
            current_user,
        )
        for r in rows
    ]


@router.post("", response_model=ContractLeaseResponse, status_code=status.HTTP_201_CREATED)
async def create_candidate_contract(
    candidate_id: uuid.UUID,
    body: ContractLeaseCreate,
    current_user: User = Depends(require_roles(*LEGAL_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> ContractLeaseResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="add contracts to")
    landlord_org_id = body.landlord_org_id or candidate.landlord_org_id
    landlord: Organization | None = None
    if landlord_org_id is not None:
        landlord = await db.get(Organization, landlord_org_id)
        if landlord is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Landlord organization not found"
            )
    await _validate_media_belongs_to_candidate(db, candidate_id, body.document_media_id)

    contract = ContractLease(
        candidate_id=candidate_id,
        landlord_org_id=landlord_org_id,
        contract_type=body.contract_type,
        status=body.status,
        ardhisasa_title_verified=body.ardhisasa_title_verified,
        title_search_date=body.title_search_date,
        monthly_base_rent=body.monthly_base_rent,
        revenue_share_pct=body.revenue_share_pct,
        security_deposit=body.security_deposit,
        currency_code=body.currency_code.upper(),
        term_months=body.term_months,
        rent_free_grace_months=body.rent_free_grace_months,
        escalation_pct=body.escalation_pct,
        escalation_interval_months=body.escalation_interval_months,
        has_permit_escape_clause=body.has_permit_escape_clause,
        permits_subletting_ecosystem=body.permits_subletting_ecosystem,
        has_equipment_removal_right=body.has_equipment_removal_right,
        signed_date=body.signed_date,
        commencement_date=body.commencement_date,
        expiry_date=body.expiry_date,
        document_media_id=body.document_media_id,
    )
    db.add(contract)
    await db.flush()

    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="CONTRACT_CREATED",
        actor_user_id=current_user.id,
        after={
            "contract_id": str(contract.id),
            **_contract_snapshot(contract),
            "clause_warnings": compute_clause_warnings(contract),
        },
    )
    await db.commit()
    await db.refresh(contract)
    return _serialize_contract(contract, landlord=landlord, breakdown=breakdown)


@router.patch("/{contract_id}", response_model=ContractLeaseResponse)
async def update_candidate_contract(
    candidate_id: uuid.UUID,
    contract_id: uuid.UUID,
    body: ContractLeaseUpdate,
    current_user: User = Depends(require_roles(*LEGAL_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> ContractLeaseResponse:
    candidate = await _get_candidate_or_404(db, candidate_id)
    assert_candidate_mutable(candidate, action="update contracts on")
    contract = await db.get(ContractLease, contract_id)
    if contract is None or contract.candidate_id != candidate_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contract/lease not found"
        )

    before = _contract_snapshot(contract)
    updates = body.model_dump(exclude_unset=True)

    if "landlord_org_id" in updates and updates["landlord_org_id"] is not None:
        org = await db.get(Organization, updates["landlord_org_id"])
        if org is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Landlord organization not found"
            )
    if "document_media_id" in updates:
        await _validate_media_belongs_to_candidate(db, candidate_id, updates["document_media_id"])
    if "currency_code" in updates and updates["currency_code"] is not None:
        updates["currency_code"] = updates["currency_code"].upper()

    for field, value in updates.items():
        setattr(contract, field, value)

    await db.flush()
    breakdown = await recalculate_candidate_cost_delta(db, candidate, persist=True)
    landlord = (
        await db.get(Organization, contract.landlord_org_id)
        if contract.landlord_org_id is not None
        else None
    )

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="CONTRACT_UPDATED",
        actor_user_id=current_user.id,
        before=before,
        after={
            "contract_id": str(contract.id),
            **_contract_snapshot(contract),
            "clause_warnings": compute_clause_warnings(contract),
        },
    )
    await db.commit()
    await db.refresh(contract)
    return _serialize_contract(contract, landlord=landlord, breakdown=breakdown)


@router.delete("/{contract_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_candidate_contract(
    candidate_id: uuid.UUID,
    contract_id: uuid.UUID,
    current_user: User = Depends(require_roles(*LEGAL_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    candidate = await _get_candidate_or_404(db, candidate_id)
    if candidate.stage == CandidateStage.GRADUATED_TO_INVENTORY:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete contracts from a candidate graduated to operational inventory",
        )
    contract = await db.get(ContractLease, contract_id)
    if contract is None or contract.candidate_id != candidate_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contract/lease not found"
        )

    before = _contract_snapshot(contract)
    await db.delete(contract)
    await db.flush()
    await recalculate_candidate_cost_delta(db, candidate, persist=True)

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate_id,
        action="CONTRACT_DELETED",
        actor_user_id=current_user.id,
        before={"contract_id": str(contract_id), **before},
    )
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
