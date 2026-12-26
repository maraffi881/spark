from __future__ import annotations

import asyncio
import shutil
from pathlib import Path
from typing import Any, Protocol

import boto3
from botocore.exceptions import ClientError
from fastapi import Depends

from app.config import Settings, get_settings
from app.db import AppMode, get_app_mode


class StorageError(RuntimeError):
    """Raised when object storage operations fail."""


class StorageBackend(Protocol):
    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        ...

    async def get(self, key: str) -> bytes:
        ...

    async def exists(self, key: str) -> bool:
        ...

    async def delete(self, key: str) -> bool:
        ...

    async def healthcheck(self) -> dict[str, Any]:
        ...


class LocalStorageBackend:
    """Local filesystem storage backend for V1 single-VPS deployments."""

    def __init__(self, root_dir: Path) -> None:
        self.root_dir = root_dir.resolve()
        self.root_dir.mkdir(parents=True, exist_ok=True)

    def _safe_path(self, key: str) -> Path:
        clean_key = key.lstrip("/").replace("\\", "/")
        if not clean_key or ".." in Path(clean_key).parts:
            raise StorageError(f"Invalid storage key: {key!r}")
        target = (self.root_dir / clean_key).resolve()
        if not target.is_relative_to(self.root_dir):
            raise StorageError(f"Storage key escapes root directory: {key!r}")
        return target

    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        target = self._safe_path(key)

        def _write() -> None:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)

        await asyncio.to_thread(_write)
        return key.lstrip("/")

    async def get(self, key: str) -> bytes:
        target = self._safe_path(key)
        if not target.is_file():
            raise FileNotFoundError(f"Object not found: {key}")
        return await asyncio.to_thread(target.read_bytes)

    async def exists(self, key: str) -> bool:
        target = self._safe_path(key)
        return await asyncio.to_thread(target.is_file)

    async def delete(self, key: str) -> bool:
        target = self._safe_path(key)

        def _unlink() -> bool:
            if target.is_file():
                target.unlink()
                return True
            return False

        return await asyncio.to_thread(_unlink)

    async def healthcheck(self) -> dict[str, Any]:
        def _check() -> dict[str, Any]:
            self.root_dir.mkdir(parents=True, exist_ok=True)
            probe = self.root_dir / ".healthcheck"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink()
            return {"backend": "local", "status": "ok", "root": str(self.root_dir)}

        return await asyncio.to_thread(_check)


class S3StorageBackend:
    """S3 / Cloudflare R2 compatible storage backend."""

    def __init__(
        self,
        bucket: str,
        region: str = "auto",
        endpoint_url: str | None = None,
        access_key_id: str | None = None,
        secret_access_key: str | None = None,
        key_prefix: str = "",
    ) -> None:
        self.bucket = bucket
        self.key_prefix = key_prefix.strip("/")
        self._client = boto3.client(
            "s3",
            region_name=region,
            endpoint_url=endpoint_url or None,
            aws_access_key_id=access_key_id or None,
            aws_secret_access_key=secret_access_key or None,
        )

    def _prefixed_key(self, key: str) -> str:
        clean_key = key.lstrip("/")
        if self.key_prefix and not clean_key.startswith(f"{self.key_prefix}/"):
            return f"{self.key_prefix}/{clean_key}"
        return clean_key

    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        clean_key = key.lstrip("/")
        object_key = self._prefixed_key(clean_key)
        await asyncio.to_thread(
            self._client.put_object,
            Bucket=self.bucket,
            Key=object_key,
            Body=data,
            ContentType=content_type,
        )
        return clean_key

    async def get(self, key: str) -> bytes:
        object_key = self._prefixed_key(key)

        def _read() -> bytes:
            try:
                resp = self._client.get_object(Bucket=self.bucket, Key=object_key)
                return resp["Body"].read()
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") in {"NoSuchKey", "404"}:
                    raise FileNotFoundError(f"Object not found: {key}") from exc
                raise StorageError(f"S3 read error: {exc}") from exc

        return await asyncio.to_thread(_read)

    async def exists(self, key: str) -> bool:
        object_key = self._prefixed_key(key)

        def _head() -> bool:
            try:
                self._client.head_object(Bucket=self.bucket, Key=object_key)
                return True
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey"}:
                    return False
                raise StorageError(f"S3 head error: {exc}") from exc

        return await asyncio.to_thread(_head)

    async def delete(self, key: str) -> bool:
        object_key = self._prefixed_key(key)
        await asyncio.to_thread(
            self._client.delete_object,
            Bucket=self.bucket,
            Key=object_key,
        )
        return True

    async def healthcheck(self) -> dict[str, Any]:
        await asyncio.to_thread(self._client.head_bucket, Bucket=self.bucket)
        return {"backend": "s3", "status": "ok", "bucket": self.bucket}


def get_storage_backend(
    settings: Settings = Depends(get_settings),
    mode: AppMode = Depends(get_app_mode),
) -> StorageBackend:
    cfg = settings if isinstance(settings, Settings) else get_settings()
    resolved_mode: AppMode = mode if mode in ("live", "playground") else "live"
    if cfg.storage_backend == "s3":
        return S3StorageBackend(
            bucket=cfg.s3_bucket,
            region=cfg.s3_region,
            endpoint_url=cfg.s3_endpoint_url or None,
            access_key_id=cfg.s3_access_key_id or None,
            secret_access_key=cfg.s3_secret_access_key or None,
            key_prefix="playground" if resolved_mode == "playground" else "",
        )
    root = cfg.media_local_path / "playground" if resolved_mode == "playground" else cfg.media_local_path
    return LocalStorageBackend(root)


async def clear_playground_storage(settings: Settings | None = None) -> None:
    """Remove all locally stored files under the isolated Playground media directory."""
    cfg = settings or get_settings()
    if cfg.storage_backend != "local":
        return
    pg_root = (cfg.media_local_path / "playground").resolve()

    def _wipe() -> None:
        if pg_root.exists() and pg_root.is_dir():
            shutil.rmtree(pg_root)
        pg_root.mkdir(parents=True, exist_ok=True)

    await asyncio.to_thread(_wipe)
