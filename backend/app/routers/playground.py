from __future__ import annotations

from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from fastapi import APIRouter, Depends

from app.auth import ALL_AUTHENTICATED, require_roles
from app.db import AppMode, get_app_mode, get_playground_db
from app.models.site_planner import (
    DemandLead,
    OperationalSiteMirror,
    SearchRing,
    SiteCandidate,
    User,
)
from app.seed import reset_playground_database

router = APIRouter(prefix="/api/v1/playground", tags=["playground"])


class PlaygroundCountsOut(BaseModel):
    demand_leads: int
    search_rings: int
    site_candidates: int
    operational_sites: int


class PlaygroundStatusResponse(BaseModel):
    active_mode: AppMode
    playground_counts: PlaygroundCountsOut


class PlaygroundResetResponse(BaseModel):
    status: str = "ok"
    mode: AppMode = "playground"
    counts: dict[str, int]


@router.get("/status", response_model=PlaygroundStatusResponse)
async def get_playground_status(
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    mode: AppMode = Depends(get_app_mode),
    pg_db: AsyncSession = Depends(get_playground_db),
) -> PlaygroundStatusResponse:
    leads_count = int(await pg_db.scalar(select(func.count(DemandLead.id))) or 0)
    rings_count = int(await pg_db.scalar(select(func.count(SearchRing.id))) or 0)
    cands_count = int(await pg_db.scalar(select(func.count(SiteCandidate.id))) or 0)
    ops_count = int(
        await pg_db.scalar(select(func.count(OperationalSiteMirror.inventory_site_id))) or 0
    )
    return PlaygroundStatusResponse(
        active_mode=mode,
        playground_counts=PlaygroundCountsOut(
            demand_leads=leads_count,
            search_rings=rings_count,
            site_candidates=cands_count,
            operational_sites=ops_count,
        ),
    )


@router.post("/reset", response_model=PlaygroundResetResponse)
async def reset_playground(
    _user: User = Depends(require_roles(*ALL_AUTHENTICATED)),
    pg_db: AsyncSession = Depends(get_playground_db),
) -> PlaygroundResetResponse:
    """Wipe and re-seed ONLY the isolated Playground database and Playground media directory."""
    counts = await reset_playground_database(pg_db)
    return PlaygroundResetResponse(status="ok", mode="playground", counts=counts)
