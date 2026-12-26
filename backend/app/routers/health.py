from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.db import AppMode, get_app_mode, get_db
from app.schemas.auth import HealthResponse
from app.storage import get_storage_backend

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check(
    db: AsyncSession = Depends(get_db),
    mode: AppMode = Depends(get_app_mode),
    settings: Settings = Depends(get_settings),
) -> HealthResponse:
    db_status = "ok"
    postgis_version: str | None = None
    try:
        res = await db.execute(text("SELECT PostGIS_Version()"))
        postgis_version = str(res.scalar_one())
    except Exception as exc:  # noqa: BLE001
        db_status = f"error: {exc.__class__.__name__}"

    storage_info: dict[str, object]
    try:
        storage_info = await get_storage_backend(settings=settings, mode=mode).healthcheck()
        if settings.auth_mode == "tailscale" and "root" in storage_info:
            storage_info = {k: v for k, v in storage_info.items() if k != "root"}
    except Exception as exc:  # noqa: BLE001
        storage_info = {
            "backend": settings.storage_backend,
            "status": f"error: {exc.__class__.__name__}",
        }

    overall_ok = db_status == "ok" and storage_info.get("status") == "ok"
    payload = HealthResponse(
        status="ok" if overall_ok else "degraded",
        app=settings.app_name,
        version=settings.app_version,
        auth_mode=settings.auth_mode,
        mode=mode,
        database=db_status,
        postgis_version=postgis_version,
        storage=storage_info,
    )
    if not overall_ok:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=payload.model_dump(),
        )
    return payload
