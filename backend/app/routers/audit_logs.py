from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import ALL_AUTHENTICATED, require_roles
from app.db import get_db
from app.models.site_planner import ActivityAuditLog, User
from app.schemas.domain import AuditLogOut

router = APIRouter(prefix="/api/v1/audit-logs", tags=["audit-logs"])


@router.get("", response_model=list[AuditLogOut])
async def list_audit_logs(
    entity_type: str | None = Query(default=None),
    entity_id: uuid.UUID | None = Query(default=None),
    action: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLogOut]:
    stmt = select(ActivityAuditLog).order_by(ActivityAuditLog.created_at.desc()).limit(limit)
    if entity_type is not None:
        stmt = stmt.where(ActivityAuditLog.entity_type == entity_type)
    if entity_id is not None:
        stmt = stmt.where(ActivityAuditLog.entity_id == entity_id)
    if action is not None:
        stmt = stmt.where(ActivityAuditLog.action == action)

    rows = (await db.execute(stmt)).scalars().all()
    return [AuditLogOut.model_validate(r) for r in rows]
