from pathlib import Path
from typing import Generator, Literal

from fastapi import Depends, Request
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

AppMode = Literal["live", "playground"]


class Base(DeclarativeBase):
    pass


def _ensure_sqlite_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///") and not database_url.startswith("sqlite:///:memory:"):
        raw_path = database_url.replace("sqlite:///", "", 1)
        db_path = Path(raw_path)
        if not db_path.is_absolute():
            db_path = Path.cwd() / db_path
        db_path.parent.mkdir(parents=True, exist_ok=True)


def build_engine(database_url: str) -> Engine:
    _ensure_sqlite_dir(database_url)
    is_sqlite = database_url.startswith("sqlite")
    connect_args = {"check_same_thread": False} if is_sqlite else {}
    engine = create_engine(
        database_url,
        connect_args=connect_args,
        pool_pre_ping=not is_sqlite,
        future=True,
    )

    if is_sqlite:
        @event.listens_for(engine, "connect")
        def _set_sqlite_pragma(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA busy_timeout=5000")
            cursor.close()

    return engine


settings = get_settings()
engine = build_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, future=True)

playground_engine = build_engine(settings.resolved_playground_database_url)
PlaygroundSessionLocal = sessionmaker(
    bind=playground_engine, autoflush=False, autocommit=False, future=True
)


def init_db(target_engine: Engine = engine) -> None:
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=target_engine)


def get_app_mode(request: Request) -> AppMode:
    raw = request.headers.get("X-App-Mode") or request.query_params.get("mode") or "live"
    return "playground" if raw.strip().lower() == "playground" else "live"


def get_db(mode: AppMode = Depends(get_app_mode)) -> Generator[Session, None, None]:
    session_factory = PlaygroundSessionLocal if mode == "playground" else SessionLocal
    db = session_factory()
    try:
        yield db
    finally:
        db.close()


def get_playground_db() -> Generator[Session, None, None]:
    db = PlaygroundSessionLocal()
    try:
        yield db
    finally:
        db.close()
