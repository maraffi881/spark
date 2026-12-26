from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    ADMIN_ONLY,
    create_access_token,
    get_current_user,
    require_roles,
    verify_password,
)
from app.config import Settings, get_settings
from app.db import get_db
from app.models.enums import AuditActorType
from app.models.site_planner import User
from app.schemas.auth import LoginRequest, TokenResponse, UserResponse
from app.services.audit import record_audit_log
from app.services.rate_limit import rate_limit_ip

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post(
    "/login",
    response_model=TokenResponse,
    dependencies=[
        Depends(
            rate_limit_ip(
                bucket="auth_login",
                limit_setting="auth_login_rate_limit_requests",
            )
        )
    ],
)
async def login(
    body: LoginRequest,
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TokenResponse:
    normalized_email = body.email.strip().lower()
    stmt = select(User).where(func.lower(User.email) == normalized_email)
    result = await db.execute(stmt)
    user = result.scalar_one_or_none()

    if (
        user is None
        or not user.password_hash
        or not verify_password(body.password, user.password_hash)
    ):
        await record_audit_log(
            db,
            entity_type="auth",
            entity_id=user.id if user is not None else uuid.uuid5(uuid.NAMESPACE_DNS, normalized_email),
            action="AUTH_LOGIN_FAILED",
            actor_user_id=user.id if user is not None else None,
            actor_type=AuditActorType.HUMAN,
            after={"reason": "invalid_credentials"},
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        await record_audit_log(
            db,
            entity_type="auth",
            entity_id=user.id,
            action="AUTH_LOGIN_FAILED",
            actor_user_id=user.id,
            actor_type=AuditActorType.HUMAN,
            after={"reason": "inactive_account"},
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )

    await record_audit_log(
        db,
        entity_type="auth",
        entity_id=user.id,
        action="AUTH_LOGIN_SUCCESS",
        actor_user_id=user.id,
        actor_type=AuditActorType.HUMAN,
        after={"role": user.role.value, "auth_mode": settings.auth_mode},
    )
    await db.commit()
    token = create_access_token(user, settings)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: User = Depends(get_current_user)) -> UserResponse:
    return UserResponse.model_validate(current_user)


@router.get("/dev-users", response_model=list[UserResponse])
async def list_dev_users(
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[UserResponse]:
    """Convenience list of seeded dev accounts for the Phase 3 dev role switcher."""
    if settings.auth_mode != "jwt_dev":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dev user listing is only enabled when AUTH_MODE=jwt_dev",
        )
    result = await db.execute(select(User).where(User.is_active.is_(True)).order_by(User.role))
    return [UserResponse.model_validate(u) for u in result.scalars().all()]


@router.get("/users", response_model=list[UserResponse])
async def list_users_admin(
    _admin: User = Depends(require_roles(*ADMIN_ONLY)),
    db: AsyncSession = Depends(get_db),
) -> list[UserResponse]:
    result = await db.execute(select(User).order_by(User.created_at))
    return [UserResponse.model_validate(u) for u in result.scalars().all()]
