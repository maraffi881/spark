from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient

from app.config import get_settings
from app.storage import LocalStorageBackend, get_storage_backend


async def _login_admin(client: AsyncClient, mode: str = "live") -> dict[str, str]:
    resp = await client.post(
        "/api/auth/login",
        json={"email": "admin@voltbay.ke", "password": "voltbay-dev-pass"},
        headers={"X-App-Mode": mode},
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}", "X-App-Mode": mode}


def test_storage_backend_isolated_by_mode():
    settings = get_settings()
    live_storage = get_storage_backend(settings=settings, mode="live")
    pg_storage = get_storage_backend(settings=settings, mode="playground")
    if isinstance(live_storage, LocalStorageBackend) and isinstance(pg_storage, LocalStorageBackend):
        assert pg_storage.root_dir == (live_storage.root_dir / "playground").resolve()
        assert pg_storage.root_dir != live_storage.root_dir


@pytest.mark.asyncio
async def test_health_reports_active_mode(client: AsyncClient):
    live_res = await client.get("/api/health")
    assert live_res.status_code == 200
    assert live_res.json()["mode"] == "live"

    pg_res = await client.get("/api/health", headers={"X-App-Mode": "playground"})
    assert pg_res.status_code == 200
    assert pg_res.json()["mode"] == "playground"


@pytest.mark.asyncio
async def test_live_and_playground_data_isolation_and_reset(client: AsyncClient):
    # Ensure Playground is seeded cleanly before testing
    pg_headers = await _login_admin(client, mode="playground")
    reset_init = await client.post("/api/v1/playground/reset", headers=pg_headers)
    assert reset_init.status_code == 200, reset_init.text
    assert reset_init.json()["counts"]["search_rings"] == 2
    assert reset_init.json()["counts"]["site_candidates"] == 4

    # Same JWT works seamlessly across both Live and Playground because foundational user UUIDs match
    live_headers = {**pg_headers, "X-App-Mode": "live"}

    marker = uuid.uuid4().hex[:8]
    pg_lead_title = f"PG Isolation Lead {marker}"
    live_lead_title = f"LIVE Isolation Lead {marker}"

    # 1. Create a Demand Lead ONLY in Playground
    create_pg = await client.post(
        "/api/v1/demand-leads",
        headers=pg_headers,
        json={
            "title": pg_lead_title,
            "city_county": "Nairobi",
            "source_type": "SCOUT_STAGE_COUNT",
            "lat": -1.251,
            "lng": 36.812,
            "estimated_daily_riders": 150,
        },
    )
    assert create_pg.status_code == 201, create_pg.text

    # 2. Verify Playground sees it, Live does NOT
    pg_leads = await client.get("/api/v1/demand-leads", headers=pg_headers)
    live_leads = await client.get("/api/v1/demand-leads", headers=live_headers)
    assert any(lead["title"] == pg_lead_title for lead in pg_leads.json())
    assert not any(lead["title"] == pg_lead_title for lead in live_leads.json())

    # 3. Create a Demand Lead ONLY in Live
    create_live = await client.post(
        "/api/v1/demand-leads",
        headers=live_headers,
        json={
            "title": live_lead_title,
            "city_county": "Nairobi",
            "source_type": "TRIP_ANCHOR",
            "lat": -1.292,
            "lng": 36.821,
            "estimated_daily_riders": 180,
        },
    )
    assert create_live.status_code == 201, create_live.text

    # 4. Reset Playground -> removes pg_lead_title, keeps Live untouched!
    reset_res = await client.post("/api/v1/playground/reset", headers=pg_headers)
    assert reset_res.status_code == 200, reset_res.text

    pg_leads_after = await client.get("/api/v1/demand-leads", headers=pg_headers)
    live_leads_after = await client.get("/api/v1/demand-leads", headers=live_headers)

    assert not any(lead["title"] == pg_lead_title for lead in pg_leads_after.json())
    assert len(pg_leads_after.json()) == 3  # Nairobi sample dataset restored
    assert any(lead["title"] == live_lead_title for lead in live_leads_after.json())
