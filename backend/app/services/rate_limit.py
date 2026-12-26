from __future__ import annotations

import math
import threading
import time
from collections import deque
from collections.abc import Callable

from fastapi import Depends, HTTPException, Request, Response, status

from app.auth import get_current_user
from app.config import Settings, get_settings
from app.models.site_planner import User


class SlidingWindowRateLimiter:
    """In-process thread-safe sliding-window rate limiter for AI and sensitive endpoints."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def check(
        self,
        key: str,
        *,
        limit: int,
        window_seconds: int,
        now: float | None = None,
    ) -> tuple[bool, int, int]:
        """Return (allowed, remaining, retry_after_seconds)."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - float(window_seconds)

        with self._lock:
            dq = self._buckets.get(key)
            if dq is None:
                dq = deque()
                self._buckets[key] = dq

            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= limit:
                oldest = dq[0]
                retry_after = max(1, math.ceil((oldest + window_seconds) - ts))
                return False, 0, retry_after

            dq.append(ts)
            remaining = max(0, limit - len(dq))
            return True, remaining, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


rate_limiter = SlidingWindowRateLimiter()


def reset_rate_limiter() -> None:
    rate_limiter.reset()


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def rate_limit_user(
    *,
    bucket: str,
    limit_setting: str,
    window_setting: str = "ai_rate_limit_window_seconds",
) -> Callable[..., None]:
    """FastAPI dependency enforcing per-user sliding-window rate limits."""

    async def _dependency(
        response: Response,
        current_user: User = Depends(get_current_user),
        settings: Settings = Depends(get_settings),
    ) -> None:
        if not settings.rate_limit_enabled:
            return
        limit = max(1, int(getattr(settings, limit_setting)))
        window = max(1, int(getattr(settings, window_setting)))
        key = f"{bucket}:user:{current_user.id}"
        allowed, remaining, retry_after = rate_limiter.check(
            key, limit=limit, window_seconds=window
        )
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Rate limit exceeded for '{bucket}' ({limit} requests per {window}s). "
                    f"Retry after {retry_after}s."
                ),
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                },
            )

    return _dependency


def rate_limit_ip(
    *,
    bucket: str,
    limit_setting: str,
    window_setting: str = "ai_rate_limit_window_seconds",
) -> Callable[..., None]:
    """FastAPI dependency enforcing per-client-IP sliding-window rate limits (e.g., login)."""

    async def _dependency(
        request: Request,
        response: Response,
        settings: Settings = Depends(get_settings),
    ) -> None:
        if not settings.rate_limit_enabled:
            return
        limit = max(1, int(getattr(settings, limit_setting)))
        window = max(1, int(getattr(settings, window_setting)))
        key = f"{bucket}:ip:{_client_ip(request)}"
        allowed, remaining, retry_after = rate_limiter.check(
            key, limit=limit, window_seconds=window
        )
        response.headers["X-RateLimit-Limit"] = str(limit)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Rate limit exceeded for '{bucket}'. Retry after {retry_after}s."
                ),
                headers={
                    "Retry-After": str(retry_after),
                    "X-RateLimit-Limit": str(limit),
                    "X-RateLimit-Remaining": "0",
                },
            )

    return _dependency
