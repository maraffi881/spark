from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db import engine
from app.routers import (
    audit_logs,
    auth,
    candidates,
    demand_leads,
    health,
    map_geojson,
    organizations,
    rubrics,
    search_rings,
)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    yield
    await engine.dispose()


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

    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(organizations.router)
    app.include_router(demand_leads.router)
    app.include_router(search_rings.router)
    app.include_router(candidates.router)
    app.include_router(rubrics.router)
    app.include_router(map_geojson.router)
    app.include_router(audit_logs.router)

    return app


app = create_app()
