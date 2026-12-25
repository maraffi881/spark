from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.enums import AuditActorType
from app.models.site_planner import ActivityAuditLog


def to_json_safe(value: Any) -> Any:
    """Recursively convert domain Python values to JSONB-serializable structures."""
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): to_json_safe(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [to_json_safe(v) for v in value]
    return str(value)


async def record_audit_log(
    db: AsyncSession,
    *,
    entity_type: str,
    entity_id: uuid.UUID,
    action: str,
    actor_user_id: uuid.UUID | None,
    actor_type: AuditActorType = AuditActorType.HUMAN,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> ActivityAuditLog:
    entry = ActivityAuditLog(
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor_user_id=actor_user_id,
        actor_type=actor_type,
        before_json=to_json_safe(before) if before is not None else None,
        after_json=to_json_safe(after) if after is not None else None,
    )
    db.add(entry)
    await db.flush()
    return entry
