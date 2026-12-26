from __future__ import annotations

import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware

from app.config import Settings, get_settings
from app.db import dispose_engines
from app.routers import (
    alerts,
    audit_logs,
    auth,
    candidates,
    contracts,
    demand_leads,
    handoff,
    health,
    map_geojson,
    media,
    organizations,
    permits,
    playground,
    rubrics,
    scout,
    search_rings,
    tss,
)

logger = logging.getLogger(__name__)

_DEFAULT_DEV_JWT_SECRET = "voltbay-local-dev-secret-change-in-prod-9f8e7d6c5b4a"


def validate_runtime_security_config(settings: Settings) -> None:
    """Warn or fail fast if production Tailscale deployment still uses weak/default JWT secret."""
    is_weak_secret = (
        not settings.jwt_secret
        or settings.jwt_secret == _DEFAULT_DEV_JWT_SECRET
        or "change-me" in settings.jwt_secret.lower()
        or len(settings.jwt_secret) < 32
    )
    if is_weak_secret and settings.require_secure_config:
        raise RuntimeError(
            "REQUIRE_SECURE_CONFIG=true refuses startup with default or short (<32 char) JWT_SECRET. "
            "Generate a random secret via: openssl rand -hex 32"
        )
    if is_weak_secret and settings.auth_mode == "tailscale":
        logger.warning(
            "AUTH_MODE=tailscale is running with a weak or default JWT_SECRET; "
            "set a 32+ byte random JWT_SECRET and REQUIRE_SECURE_CONFIG=true in production."
        )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    validate_runtime_security_config(get_settings())
    yield
    await dispose_engines()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def add_security_headers(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "geolocation=(self), microphone=(self), camera=(self)"
        )
        return response

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(organizations.router)
    app.include_router(demand_leads.router)
    app.include_router(search_rings.router)
    app.include_router(candidates.router)
    app.include_router(tss.router)
    app.include_router(contracts.router)
    app.include_router(permits.router)
    app.include_router(media.router)
    app.include_router(scout.router)
    app.include_router(handoff.router)
    app.include_router(rubrics.router)
    app.include_router(map_geojson.router)
    app.include_router(audit_logs.router)
    app.include_router(alerts.router)
    app.include_router(playground.router)

    return app


app = create_app()
