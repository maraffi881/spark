from __future__ import annotations

from collections.abc import AsyncGenerator
from typing import Literal

from fastapi import Depends, Request
from sqlalchemy import MetaData
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import get_settings

AppMode = Literal["live", "playground"]

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_N_name)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}

SITE_PLANNER_SCHEMA = "site_planner"


class Base(DeclarativeBase):
    metadata = MetaData(schema=SITE_PLANNER_SCHEMA, naming_convention=NAMING_CONVENTION)


settings = get_settings()

engine = create_async_engine(
    settings.database_url,
    echo=False,
    pool_pre_ping=True,
)
async_session_factory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)

playground_engine = create_async_engine(
    settings.resolved_playground_database_url,
    echo=False,
    pool_pre_ping=True,
)
playground_session_factory = async_sessionmaker(
    playground_engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


def get_app_mode(request: Request) -> AppMode:
    raw = request.headers.get("X-App-Mode") or request.query_params.get("mode") or "live"
    return "playground" if raw.strip().lower() == "playground" else "live"


def get_engine(mode: AppMode = "live") -> AsyncEngine:
    return playground_engine if mode == "playground" else engine


def get_session_factory(mode: AppMode = "live") -> async_sessionmaker[AsyncSession]:
    return playground_session_factory if mode == "playground" else async_session_factory


async def dispose_engines() -> None:
    await engine.dispose()
    await playground_engine.dispose()


async def get_db(mode: AppMode = Depends(get_app_mode)) -> AsyncGenerator[AsyncSession, None]:
    factory = get_session_factory(mode)
    async with factory() as session:
        yield session


async def get_playground_db() -> AsyncGenerator[AsyncSession, None]:
    async with playground_session_factory() as session:
        yield session
