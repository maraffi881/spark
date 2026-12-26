from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, PIPELINE_WRITERS, require_roles
from app.db import get_db
from app.models.enums import AlertSeverity, AlertStatus, AlertType, UserRole
from app.models.site_planner import Alert, User
from app.schemas.phase6 import (
    AlertResponse,
    AlertSummaryResponse,
    RunChaserRequest,
    RunChaserResponse,
)
from app.services.audit import record_audit_log
from app.services.chaser import run_pipeline_chaser
from app.services.security import get_scout_visible_entity_ids

router = APIRouter(prefix="/api/v1/alerts", tags=["alerts"])

ALERT_ACTION_ROLES = (
    UserRole.ADMIN,
    UserRole.ACQUISITION_MGR,
    UserRole.ENGINEER,
    UserRole.LEGAL,
)


def _filter_alerts_for_scout(
    rows: list[Alert],
    *,
    visible_cands: set[uuid.UUID],
    visible_rings: set[uuid.UUID],
) -> list[Alert]:
    filtered: list[Alert] = []
    for row in rows:
        if (row.entity_type == "site_candidate" and row.entity_id in visible_cands) or (
            row.entity_type == "search_ring" and row.entity_id in visible_rings
        ):
            filtered.append(row)
        elif row.entity_type == "permit_utility_task":
            meta_cid = (row.metadata_json or {}).get("candidate_id")
            if meta_cid:
                try:
                    if uuid.UUID(str(meta_cid)) in visible_cands:
                        filtered.append(row)
                except ValueError:
                    pass
    return filtered


@router.get("", response_model=list[AlertResponse])
async def list_alerts(
    status_filter: AlertStatus | None = Query(default=None, alias="status"),
    severity: AlertSeverity | None = Query(default=None),
    alert_type: AlertType | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    entity_id: uuid.UUID | None = Query(default=None),
    include_resolved: bool = Query(default=False),
    limit: int = Query(default=100, ge=1, le=500),
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[AlertResponse]:
    stmt = select(Alert)
    if status_filter is not None:
        stmt = stmt.where(Alert.status == status_filter)
    elif not include_resolved:
        stmt = stmt.where(Alert.status != AlertStatus.RESOLVED)

    if severity is not None:
        stmt = stmt.where(Alert.severity == severity)
    if alert_type is not None:
        stmt = stmt.where(Alert.alert_type == alert_type)
    if entity_type is not None:
        stmt = stmt.where(Alert.entity_type == entity_type)
    if entity_id is not None:
        stmt = stmt.where(Alert.entity_id == entity_id)

    severity_order = case(
        (Alert.severity == AlertSeverity.CRITICAL, 0),
        (Alert.severity == AlertSeverity.WARNING, 1),
        else_=2,
    )
    status_order = case(
        (Alert.status == AlertStatus.OPEN, 0),
        (Alert.status == AlertStatus.ACKNOWLEDGED, 1),
        else_=2,
    )
    stmt = stmt.order_by(
        status_order.asc(),
        severity_order.asc(),
        Alert.last_seen_at.desc(),
    )
    if current_user.role != UserRole.FIELD_SCOUT:
        stmt = stmt.limit(limit)

    rows = list((await db.execute(stmt)).scalars().all())
    if current_user.role == UserRole.FIELD_SCOUT:
        visible_cands, visible_rings = await get_scout_visible_entity_ids(db, current_user.id)
        rows = _filter_alerts_for_scout(
            rows, visible_cands=visible_cands, visible_rings=visible_rings
        )[:limit]
    return [AlertResponse.model_validate(r) for r in rows]


@router.get("/summary", response_model=AlertSummaryResponse)
async def get_alerts_summary(
    current_user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> AlertSummaryResponse:
    rows = list(
        (
            await db.execute(select(Alert).where(Alert.status != AlertStatus.RESOLVED))
        )
        .scalars()
        .all()
    )
    if current_user.role == UserRole.FIELD_SCOUT:
        visible_cands, visible_rings = await get_scout_visible_entity_ids(db, current_user.id)
        rows = _filter_alerts_for_scout(
            rows, visible_cands=visible_cands, visible_rings=visible_rings
        )

    open_count = 0
    ack_count = 0
    crit_open = 0
    warn_open = 0
    info_open = 0
    by_type: dict[str, int] = {}

    for r in rows:
        if r.status == AlertStatus.OPEN:
            open_count += 1
            if r.severity == AlertSeverity.CRITICAL:
                crit_open += 1
            elif r.severity == AlertSeverity.WARNING:
                warn_open += 1
            else:
                info_open += 1
            by_type[r.alert_type.value] = by_type.get(r.alert_type.value, 0) + 1
        elif r.status == AlertStatus.ACKNOWLEDGED:
            ack_count += 1

    return AlertSummaryResponse(
        open_count=open_count,
        acknowledged_count=ack_count,
        critical_open_count=crit_open,
        warning_open_count=warn_open,
        info_open_count=info_open,
        by_type_open=by_type,
    )


@router.post("/run-chaser", response_model=RunChaserResponse)
async def trigger_pipeline_chaser(
    body: RunChaserRequest | None = None,
    current_user: User = Depends(require_roles(*PIPELINE_WRITERS)),
    db: AsyncSession = Depends(get_db),
) -> RunChaserResponse:
    req = body or RunChaserRequest()
    return await run_pipeline_chaser(
        db,
        actor_user_id=current_user.id,
        send_email=req.send_email,
        dry_run=req.dry_run,
        stalled_days=req.stalled_days,
        permit_expiry_days=req.permit_expiry_days,
        ring_scouting_days=req.ring_scouting_days,
        min_viable_candidates=req.min_viable_candidates,
    )


@router.post("/{alert_id}/acknowledge", response_model=AlertResponse)
async def acknowledge_alert(
    alert_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALERT_ACTION_ROLES)),
    db: AsyncSession = Depends(get_db),
) -> AlertResponse:
    alert = await db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")
    if alert.status == AlertStatus.RESOLVED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot acknowledge an already resolved alert",
        )

    before_status = alert.status.value
    alert.status = AlertStatus.ACKNOWLEDGED
    alert.acknowledged_by = current_user.id
    alert.acknowledged_at = datetime.now(UTC)

    await record_audit_log(
        db,
        entity_type="alert",
        entity_id=alert.id,
        action="ALERT_ACKNOWLEDGED",
        actor_user_id=current_user.id,
        before={"status": before_status},
        after={"status": alert.status.value, "dedup_key": alert.dedup_key},
    )
    await db.commit()
    await db.refresh(alert)
    return AlertResponse.model_validate(alert)


@router.post("/{alert_id}/resolve", response_model=AlertResponse)
async def resolve_alert(
    alert_id: uuid.UUID,
    current_user: User = Depends(require_roles(*ALERT_ACTION_ROLES)),
    db: AsyncSession = Depends(get_db),
) -> AlertResponse:
    alert = await db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")

    before_status = alert.status.value
    alert.status = AlertStatus.RESOLVED
    alert.resolved_at = datetime.now(UTC)
    if alert.acknowledged_by is None:
        alert.acknowledged_by = current_user.id
        alert.acknowledged_at = alert.resolved_at

    await record_audit_log(
        db,
        entity_type="alert",
        entity_id=alert.id,
        action="ALERT_RESOLVED",
        actor_user_id=current_user.id,
        before={"status": before_status},
        after={"status": alert.status.value, "dedup_key": alert.dedup_key},
    )
    await db.commit()
    await db.refresh(alert)
    return AlertResponse.model_validate(alert)
