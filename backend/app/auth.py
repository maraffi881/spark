from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db import get_db
from app.models.enums import UserRole
from app.models.site_planner import User

bearer_scheme = HTTPBearer(auto_error=False)

ADMIN_ONLY = (UserRole.ADMIN,)
PIPELINE_WRITERS = (UserRole.ADMIN, UserRole.ACQUISITION_MGR)
SCOUT_SUBMITTERS = (UserRole.ADMIN, UserRole.ACQUISITION_MGR, UserRole.FIELD_SCOUT)
ENGINEER_WRITERS = (UserRole.ADMIN, UserRole.ENGINEER)
LEGAL_WRITERS = (UserRole.ADMIN, UserRole.LEGAL, UserRole.ACQUISITION_MGR)
ALL_AUTHENTICATED = tuple(UserRole)


def hash_password(plain_password: str) -> str:
    hashed = bcrypt.hashpw(plain_password.encode("utf-8"), bcrypt.gensalt())
    return hashed.decode("utf-8")


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), password_hash.encode("utf-8"))
    except ValueError:
        return False


def create_access_token(user: User, settings: Settings | None = None) -> str:
    cfg = settings or get_settings()
    now = datetime.now(UTC)
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role.value,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=cfg.jwt_expire_minutes)).timestamp()),
    }
    return jwt.encode(payload, cfg.jwt_secret, algorithm=cfg.jwt_algorithm)


def decode_access_token(token: str, settings: Settings | None = None) -> dict:
    cfg = settings or get_settings()
    try:
        return jwt.decode(token, cfg.jwt_secret, algorithms=[cfg.jwt_algorithm])
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


async def _load_user_by_email(db: AsyncSession, email: str) -> User | None:
    stmt = select(User).where(func.lower(User.email) == email.strip().lower())
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def _load_user_by_id(db: AsyncSession, user_id: str) -> User | None:
    try:
        parsed = uuid.UUID(user_id)
    except ValueError:
        return None
    stmt = select(User).where(User.id == parsed)
    result = await db.execute(stmt)
    return result.scalar_one_or_none()


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> User:
    user: User | None = None

    if settings.auth_mode == "tailscale":
        ts_email = request.headers.get(settings.tailscale_user_header)
        if ts_email:
            if "," in ts_email or "\n" in ts_email or "\r" in ts_email:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Malformed Tailscale identity header",
                )
            user = await _load_user_by_email(db, ts_email)
            if user is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail=f"Tailscale user '{ts_email}' is not registered in Site Planner",
                )
        elif credentials is not None:
            # Allow signed JWT fallback (e.g. invite-only Mobile PWA /scout sessions)
            payload = decode_access_token(credentials.credentials, settings)
            user = await _load_user_by_id(db, str(payload.get("sub", "")))
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f"Missing {settings.tailscale_user_header} header or Bearer token",
            )
    else:
        if credentials is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing Bearer token",
                headers={"WWW-Authenticate": "Bearer"},
            )
        payload = decode_access_token(credentials.credentials, settings)
        user = await _load_user_by_id(db, str(payload.get("sub", "")))

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authenticated user not found",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive",
        )
    return user


def require_roles(*allowed_roles: UserRole) -> Callable[..., User]:
    async def _guard(current_user: User = Depends(get_current_user)) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Role '{current_user.role.value}' is not authorized for this action. "
                    f"Required: {[r.value for r in allowed_roles]}"
                ),
            )
        return current_user

    return _guard
