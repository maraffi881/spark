from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ADMIN_ONLY, require_roles
from app.db import get_db
from app.models.enums import (
    CandidateStage,
    OperationalSiteStatus,
    SearchRingStatus,
)
from app.models.site_planner import (
    InventoryHandoffSnapshot,
    OperationalSiteMirror,
    SearchRing,
    SiteCandidate,
    SiteMedia,
    User,
)
from app.schemas.phase4 import (
    GraduateNtpRequest,
    GraduateNtpResponse,
    HandoffGateCheckItem,
    HandoffReadinessResponse,
    InventoryHandoffSnapshotResponse,
    SiblingCandidateOut,
)
from app.services.audit import record_audit_log
from app.services.handoff import (
    build_immutable_snapshot_payload,
    evaluate_ntp_readiness,
    generate_next_inventory_site_id,
)
from app.services.security import NON_SCOUT_READERS, mask_handoff_payload_for_viewer

router = APIRouter(prefix="/api/v1/candidates/{candidate_id}", tags=["handoff"])


async def _get_candidate_and_ring(
    db: AsyncSession, candidate_id: uuid.UUID
) -> tuple[SiteCandidate, SearchRing]:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    ring = await db.get(SearchRing, candidate.search_ring_id)
    if ring is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Parent search ring not found"
        )
    return candidate, ring


@router.get("/handoff-readiness", response_model=HandoffReadinessResponse)
async def get_handoff_readiness(
    candidate_id: uuid.UUID,
    _user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> HandoffReadinessResponse:
    candidate, ring = await _get_candidate_and_ring(db, candidate_id)
    readiness = await evaluate_ntp_readiness(db, candidate)
    suggested_id = candidate.inventory_site_id or await generate_next_inventory_site_id(db, ring)

    return HandoffReadinessResponse(
        candidate_id=candidate.id,
        candidate_code=candidate.candidate_code,
        current_stage=candidate.stage,
        ready_for_ntp=readiness.ready,
        already_graduated=readiness.already_graduated,
        suggested_inventory_site_id=suggested_id,
        checks=[
            HandoffGateCheckItem(
                key=c.key,
                label=c.label,
                passed=c.passed,
                detail=c.detail,
            )
            for c in readiness.checks
        ],
        gate_failures=readiness.gate_failures,
        mandatory_permits_total=readiness.mandatory_permits_total,
        mandatory_permits_approved=readiness.mandatory_permits_approved,
        sibling_candidates=[
            SiblingCandidateOut(
                id=s.id,
                candidate_code=s.candidate_code,
                name=s.name,
                stage=s.stage,
                decision_tier=s.decision_tier.value,
            )
            for s in readiness.siblings
        ],
    )


@router.post(
    "/graduate-ntp",
    response_model=GraduateNtpResponse,
    status_code=status.HTTP_201_CREATED,
)
async def graduate_candidate_ntp(
    candidate_id: uuid.UUID,
    body: GraduateNtpRequest,
    current_user: User = Depends(require_roles(*ADMIN_ONLY)),
    db: AsyncSession = Depends(get_db),
) -> GraduateNtpResponse:
    """Issue Stage 4B Notice to Proceed (NTP) and create an immutable Inventory Handoff Snapshot."""
    candidate, ring = await _get_candidate_and_ring(db, candidate_id)

    # Immutability guard: never overwrite or re-issue an existing snapshot
    existing_snap = await db.scalar(
        select(InventoryHandoffSnapshot).where(
            InventoryHandoffSnapshot.candidate_id == candidate.id
        )
    )
    if existing_snap is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": (
                    f"Immutable handoff snapshot already exists for '{candidate.candidate_code}' "
                    f"({existing_snap.inventory_site_id})."
                ),
                "gate_failures": ["Snapshot already issued and cannot be mutated."],
            },
        )

    readiness = await evaluate_ntp_readiness(db, candidate)
    if not readiness.ready:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": (
                    f"Candidate '{candidate.candidate_code}' does not satisfy Stage 4B NTP gates."
                ),
                "gate_failures": readiness.gate_failures,
            },
        )

    inventory_site_id = (
        body.inventory_site_id.strip().upper()
        if body.inventory_site_id and body.inventory_site_id.strip()
        else await generate_next_inventory_site_id(db, ring)
    )

    # Ensure inventory_site_id is globally unique across snapshots & operational mirror
    dup_snap = await db.scalar(
        select(InventoryHandoffSnapshot.id).where(
            InventoryHandoffSnapshot.inventory_site_id == inventory_site_id
        )
    )
    dup_mirror = await db.get(OperationalSiteMirror, inventory_site_id)
    if dup_snap is not None or dup_mirror is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "message": f"Inventory Site ID '{inventory_site_id}' is already in use.",
                "gate_failures": [f"Duplicate inventory_site_id: {inventory_site_id}"],
            },
        )

    media_rows = list(
        (
            await db.execute(
                select(SiteMedia)
                .where(SiteMedia.candidate_id == candidate.id)
                .order_by(SiteMedia.created_at.asc())
            )
        ).scalars().all()
    )

    now = datetime.now(UTC)
    previous_stage = candidate.stage

    siblings_moved: list[str] = []
    if body.move_siblings_to_reserve:
        for sib in readiness.siblings:
            sib_prev = sib.stage
            sib.stage = CandidateStage.RESERVE_BACKUP
            siblings_moved.append(sib.candidate_code)
            await record_audit_log(
                db,
                entity_type="site_candidate",
                entity_id=sib.id,
                action="STAGE_TRANSITION",
                actor_user_id=current_user.id,
                before={"stage": sib_prev.value},
                after={
                    "stage": CandidateStage.RESERVE_BACKUP.value,
                    "reason": f"Ring winner {candidate.candidate_code} graduated as {inventory_site_id}",
                },
            )

    payload = build_immutable_snapshot_payload(
        inventory_site_id=inventory_site_id,
        candidate=candidate,
        ring=ring,
        readiness=readiness,
        media_rows=media_rows,
        issued_by=current_user,
        issued_at=now,
        notes=body.notes,
        siblings_moved=siblings_moved,
    )

    snapshot = InventoryHandoffSnapshot(
        candidate_id=candidate.id,
        inventory_site_id=inventory_site_id,
        ntp_issued_by=current_user.id,
        ntp_issued_at=now,
        snapshot_payload=payload,
        sync_status=body.sync_status,
        synced_at=now,
    )
    db.add(snapshot)

    mirror = OperationalSiteMirror(
        inventory_site_id=inventory_site_id,
        name=candidate.name,
        location_point=candidate.location_point,
        operational_status=OperationalSiteStatus.BUILDING,
        charging_bays=readiness.tss.planned_charging_bays if readiness.tss else None,
        last_synced_at=now,
    )
    db.add(mirror)

    previous_ring_status = ring.status
    candidate.inventory_site_id = inventory_site_id
    candidate.stage = CandidateStage.GRADUATED_TO_INVENTORY
    ring.status = SearchRingStatus.FULFILLED

    await db.flush()

    await record_audit_log(
        db,
        entity_type="search_ring",
        entity_id=ring.id,
        action="RING_FULFILLED",
        actor_user_id=current_user.id,
        before={"status": previous_ring_status.value},
        after={
            "status": ring.status.value,
            "winning_candidate_id": str(candidate.id),
            "inventory_site_id": inventory_site_id,
        },
    )

    await record_audit_log(
        db,
        entity_type="site_candidate",
        entity_id=candidate.id,
        action="NTP_GRADUATED",
        actor_user_id=current_user.id,
        before={"stage": previous_stage.value, "inventory_site_id": None},
        after={
            "stage": CandidateStage.GRADUATED_TO_INVENTORY.value,
            "inventory_site_id": inventory_site_id,
            "snapshot_id": str(snapshot.id),
            "integrity_sha256": payload.get("integrity_sha256"),
            "siblings_moved_to_reserve": siblings_moved,
            "ring_status": ring.status.value,
        },
    )

    await db.commit()
    await db.refresh(snapshot)

    return GraduateNtpResponse(
        candidate_id=candidate.id,
        candidate_code=candidate.candidate_code,
        inventory_site_id=inventory_site_id,
        previous_stage=previous_stage,
        current_stage=candidate.stage,
        ring_status=ring.status.value,
        siblings_moved_to_reserve=siblings_moved,
        snapshot=InventoryHandoffSnapshotResponse.model_validate(snapshot),
    )


@router.get("/handoff-snapshot", response_model=InventoryHandoffSnapshotResponse | None)
async def get_handoff_snapshot(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> InventoryHandoffSnapshotResponse | None:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    snap = await db.scalar(
        select(InventoryHandoffSnapshot).where(
            InventoryHandoffSnapshot.candidate_id == candidate_id
        )
    )
    if snap is None:
        return None
    out = InventoryHandoffSnapshotResponse.model_validate(snap)
    return out.model_copy(
        update={
            "snapshot_payload": mask_handoff_payload_for_viewer(
                out.snapshot_payload, current_user
            )
        }
    )


@router.get("/handoff-snapshot/json")
async def download_handoff_snapshot_json(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> Response:
    candidate = await db.get(SiteCandidate, candidate_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Site candidate not found"
        )
    snap = await db.scalar(
        select(InventoryHandoffSnapshot).where(
            InventoryHandoffSnapshot.candidate_id == candidate_id
        )
    )
    if snap is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No handoff snapshot has been generated for this candidate yet",
        )

    filename = f"{snap.inventory_site_id}-handoff.json"
    safe_payload = mask_handoff_payload_for_viewer(snap.snapshot_payload, current_user)
    body = json.dumps(safe_payload, indent=2, sort_keys=False)
    return Response(
        content=body.encode("utf-8"),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=300",
        },
    )
