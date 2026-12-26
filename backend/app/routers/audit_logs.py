from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_roles
from app.db import get_db
from app.models.enums import UserRole
from app.models.site_planner import ActivityAuditLog, User
from app.schemas.domain import AuditLogOut
from app.services.security import NON_SCOUT_READERS, mask_audit_log_for_viewer

router = APIRouter(prefix="/api/v1/audit-logs", tags=["audit-logs"])


@router.get("", response_model=list[AuditLogOut])
async def list_audit_logs(
    entity_type: str | None = Query(default=None),
    entity_id: uuid.UUID | None = Query(default=None),
    action: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    current_user: User = Depends(require_roles(*NON_SCOUT_READERS)),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLogOut]:
    stmt = select(ActivityAuditLog).order_by(ActivityAuditLog.created_at.desc()).limit(limit)
    if current_user.role == UserRole.VIEWER:
        stmt = stmt.where(ActivityAuditLog.entity_type.notin_(["organization", "auth"]))
    if entity_type is not None:
        stmt = stmt.where(ActivityAuditLog.entity_type == entity_type)
    if entity_id is not None:
        stmt = stmt.where(ActivityAuditLog.entity_id == entity_id)
    if action is not None:
        stmt = stmt.where(ActivityAuditLog.action == action)

    rows = (await db.execute(stmt)).scalars().all()
    return [
        mask_audit_log_for_viewer(AuditLogOut.model_validate(r), current_user)
        for r in rows
    ]
