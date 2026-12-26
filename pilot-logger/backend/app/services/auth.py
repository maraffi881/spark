"""Lightweight auth dependency compatible with Tailscale Serve and open local dev."""

from typing import Optional

from fastapi import Header, HTTPException, status

from app.config import get_settings


def get_current_actor(
    tailscale_user_login: Optional[str] = Header(default=None, alias="Tailscale-User-Login"),
) -> str:
    settings = get_settings()
    if settings.auth_mode.lower() == "tailscale":
        if not tailscale_user_login:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing Tailscale-User-Login header. Access this service via Tailscale Serve.",
            )
        user = tailscale_user_login.strip().lower()
        allowed = settings.allowed_tailscale_users
        if allowed and user not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User {user} is not authorized for this pilot station logger.",
            )
        return user

    return (tailscale_user_login or "attendant@local").strip().lower()
