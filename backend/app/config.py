from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SPARK Site Planner API"
    app_version: str = "0.1.0"

    database_url: str = (
        "postgresql+asyncpg://spark:spark_dev_password@localhost:5432/spark_site_planner"
    )

    auth_mode: Literal["jwt_dev", "tailscale"] = "jwt_dev"
    jwt_secret: str = "spark-local-dev-secret-change-in-prod-9f8e7d6c5b4a"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 720
    tailscale_user_header: str = "Tailscale-User-Login"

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

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def media_local_path(self) -> Path:
        return Path(self.media_local_root).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
