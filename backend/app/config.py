from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine.url import make_url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "VoltBay Site Planner API"
    app_version: str = "0.1.0"

    database_url: str = (
        "postgresql+asyncpg://spark:spark_dev_password@localhost:5432/spark_site_planner"
    )
    playground_database_url: str = ""

    auth_mode: Literal["jwt_dev", "tailscale"] = "jwt_dev"
    jwt_secret: str = "voltbay-local-dev-secret-change-in-prod-9f8e7d6c5b4a"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720
    tailscale_user_header: str = "Tailscale-User-Login"
    require_secure_config: bool = False

    # Rate limiting (Phase 6 hardening)
    rate_limit_enabled: bool = True
    ai_rate_limit_requests: int = 10
    ai_rate_limit_window_seconds: int = 60
    scout_submit_rate_limit_requests: int = 20
    enrich_rate_limit_requests: int = 15
    auth_login_rate_limit_requests: int = 30
    scout_max_photos_per_submission: int = 10
    scout_max_total_upload_bytes: int = 50 * 1024 * 1024  # 50 MB total per submission

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    storage_backend: Literal["local", "s3"] = "local"
    media_local_root: str = "../data/media"
    media_max_upload_bytes: int = 25 * 1024 * 1024  # 25 MB

    s3_bucket: str = "spark-media"
    s3_region: str = "auto"
    s3_endpoint_url: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""

    gemini_api_key: str = Field(default="")
    gemini_model: str = "gemini-2.5-flash"
    default_fx_kes_per_usd: float = 129.0
    graveyard_proximity_meters: int = 50

    enrichment_timeout_seconds: float = 6.0
    pvgis_api_url: str = "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc"
    overpass_api_url: str = "https://overpass-api.de/api/interpreter"
    enrichment_background_enabled: bool = True

    # Phase 6: Pipeline Chaser & Optional SMTP Email Digest
    chaser_stalled_days: int = 14
    chaser_permit_expiry_days: int = 14
    chaser_ring_scouting_days: int = 21
    chaser_min_viable_candidates: int = 2

    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "voltbay-alerts@localhost"
    smtp_use_tls: bool = True
    alert_digest_recipients: str = ""

    @property
    def alert_digest_recipient_list(self) -> list[str]:
        return [r.strip() for r in self.alert_digest_recipients.split(",") if r.strip()]

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def media_local_path(self) -> Path:
        return Path(self.media_local_root).resolve()

    @property
    def resolved_playground_database_url(self) -> str:
        if self.playground_database_url.strip():
            return self.playground_database_url.strip()
        url = make_url(self.database_url)
        db_name = url.database or "spark_site_planner"
        playground_db = db_name if db_name.endswith("_playground") else f"{db_name}_playground"
        return url.set(database=playground_db).render_as_string(hide_password=False)


@lru_cache
def get_settings() -> Settings:
    return Settings()
