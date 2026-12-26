from __future__ import annotations

import pytest
from httpx import ASGITransport, AsyncClient

from app.config import get_settings
from app.db import async_session_factory, engine
from app.main import create_app
from app.seed import seed_database
from app.services.rate_limit import reset_rate_limiter


@pytest.fixture(autouse=True)
def _reset_settings_cache(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("ENRICHMENT_BACKGROUND_ENABLED", "false")
    get_settings.cache_clear()
    reset_rate_limiter()
    yield
    get_settings.cache_clear()
    reset_rate_limiter()


@pytest.fixture(scope="session", autouse=True)
async def _seed_once():
    async with async_session_factory() as session:
        await seed_database(session)
    yield
    await engine.dispose()


@pytest.fixture
async def client() -> AsyncClient:
    app = create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
