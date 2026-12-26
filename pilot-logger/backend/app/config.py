from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "VoltBay Pilot #1 Logger"
    environment: str = "development"

    # Supports both SQLite (default standalone) and PostgreSQL:
    #   sqlite:///./data/pilot_logger.db
    #   postgresql+psycopg://pilot:pilot@postgres:5432/pilot_logger
    database_url: str = "sqlite:///./data/pilot_logger.db"

    # Optional isolated database URL for Playground (sandbox) mode.
    # When empty, defaults to a sibling SQLite file next to database_url
    # (or ./data/pilot_logger_playground.db when live uses PostgreSQL).
    playground_database_url: str = ""

    # Auth modes:
    #   "open"      -> local dev / trusted LAN without header enforcement
    #   "tailscale" -> reads Tailscale-User-Login header (injected by Tailscale Serve)
    auth_mode: str = "open"
    tailscale_allowed_users: str = ""  # comma-separated emails; empty = allow any tailnet user
    allow_anonymous_health: bool = True

    # CORS origins for local Vite dev (comma-separated)
    cors_origins: str = "http://localhost:5174,http://127.0.0.1:5174,http://localhost:5173"

    # Station defaults (seeded once into station_settings table)
    default_station_name: str = "VoltBay Pilot #1 — Nairobi Vocational School"
    default_station_code: str = "VB-KE-NBO-001"
    default_num_bays: int = 6
    default_kes_per_usd: float = 129.0
    default_kplc_tariff_kes_per_kwh: float = 24.5
    default_charge_rate_kes_per_kwh: float = 40.0
    auto_seed_demo_data: bool = False

    @property
    def resolved_playground_database_url(self) -> str:
        if self.playground_database_url.strip():
            return self.playground_database_url.strip()
        if self.database_url.startswith("sqlite:///") and not self.database_url.startswith(
            "sqlite:///:memory:"
        ):
            raw_path = self.database_url.replace("sqlite:///", "", 1)
            if raw_path.endswith(".db"):
                return f"sqlite:///{raw_path[:-3]}_playground.db"
            return f"sqlite:///{raw_path}_playground.db"
        return "sqlite:///./data/pilot_logger_playground.db"

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def allowed_tailscale_users(self) -> List[str]:
        return [u.strip().lower() for u in self.tailscale_allowed_users.split(",") if u.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
