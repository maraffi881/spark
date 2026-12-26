from __future__ import annotations

from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text

from app.config import get_settings
from app.db import async_session_factory
from app.models.site_planner import (
    OperationalSiteMirror,
    RubricCriterion,
    RubricVersion,
    SiteCandidate,
    User,
)
from app.seed import DEV_PASSWORD, seed_database


async def test_seed_is_idempotent_and_rubric_sums_to_100() -> None:
    async with async_session_factory() as session:
        # Running seed a second time must not duplicate records
        await seed_database(session)

        user_count = await session.scalar(select(func.count(User.id)))
        assert user_count == 6

        active_rubric = await session.scalar(
            select(RubricVersion).where(RubricVersion.is_active.is_(True))
        )
        assert active_rubric is not None
        assert active_rubric.version_label == "v1.0-kenya"

        weight_sum = await session.scalar(
            select(func.sum(RubricCriterion.weight_points)).where(
                RubricCriterion.rubric_version_id == active_rubric.id
            )
        )
        assert weight_sum == Decimal("100.00")

        cand_count = await session.scalar(select(func.count(SiteCandidate.id)))
        assert cand_count == 4

        pilot = await session.get(OperationalSiteMirror, "VB-KE-NBO-001")
        assert pilot is not None


async def test_postgis_graveyard_proximity_query_works() -> None:
    async with async_session_factory() as session:
        # Query 10m away from seeded Graveyard lot (36.8932, -1.2248)
        result = await session.execute(
            text(
                """
                SELECT candidate_code, graveyard_reason_codes
                FROM site_planner.site_candidates
                WHERE stage = 'REJECTED_GRAVEYARD'
                  AND ST_DWithin(
                      location_point,
                      ST_SetSRID(ST_MakePoint(36.89325, -1.22485), 4326)::geography,
                      50
                  )
                """
            )
        )
        rows = result.fetchall()
        assert len(rows) == 1
        assert rows[0][0] == "KE-NBO-R001-D"
        assert "SEVERE_FLOOD_RISK" in rows[0][1]


async def test_jwt_dev_login_and_rbac_enforcement(client: AsyncClient) -> None:
    # Unauthenticated request rejected
    unauth = await client.get("/api/auth/me")
    assert unauth.status_code == 401

    # Login as FIELD_SCOUT
    scout_login = await client.post(
        "/api/auth/login",
        json={"email": "scout@voltbay.ke", "password": DEV_PASSWORD},
    )
    assert scout_login.status_code == 200
    scout_token = scout_login.json()["access_token"]
    assert scout_login.json()["user"]["role"] == "FIELD_SCOUT"

    # Scout can call /me, but is blocked (403) from admin-only /users
    me_resp = await client.get(
        "/api/auth/me", headers={"Authorization": f"Bearer {scout_token}"}
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "scout@voltbay.ke"

    forbidden_resp = await client.get(
        "/api/auth/users", headers={"Authorization": f"Bearer {scout_token}"}
    )
    assert forbidden_resp.status_code == 403

    # Login as ADMIN and access admin-only /users
    admin_login = await client.post(
        "/api/auth/login",
        json={"email": "admin@voltbay.ke", "password": DEV_PASSWORD},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["access_token"]

    users_resp = await client.get(
        "/api/auth/users", headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert users_resp.status_code == 200
    assert len(users_resp.json()) == 6


async def test_tailscale_header_auth_mode(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AUTH_MODE", "tailscale")
    get_settings.cache_clear()

    # Missing Tailscale header -> 401
    resp_missing = await client.get("/api/auth/me")
    assert resp_missing.status_code == 401

    # Unknown Tailscale user -> 401
    resp_unknown = await client.get(
        "/api/auth/me", headers={"Tailscale-User-Login": "stranger@example.com"}
    )
    assert resp_unknown.status_code == 401

    # Valid Tailscale admin header -> 200 on both /me and /users
    resp_ok = await client.get(
        "/api/auth/me", headers={"Tailscale-User-Login": "admin@voltbay.ke"}
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["role"] == "ADMIN"

    resp_admin = await client.get(
        "/api/auth/users", headers={"Tailscale-User-Login": "admin@voltbay.ke"}
    )
    assert resp_admin.status_code == 200

    # Dev user listing disabled in tailscale mode
    resp_dev = await client.get("/api/auth/dev-users")
    assert resp_dev.status_code == 404
