from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient

from app.storage import LocalStorageBackend, StorageError


async def test_health_endpoint_reports_postgis_and_storage(client: AsyncClient) -> None:
    resp = await client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["database"] == "ok"
    assert body["postgis_version"] is not None
    assert body["storage"]["status"] == "ok"
    assert body["storage"]["backend"] == "local"


async def test_local_storage_roundtrip_and_path_traversal_guard(tmp_path: Path) -> None:
    storage = LocalStorageBackend(tmp_path)
    key = "candidates/KE-NBO-R001-A/street_access.jpg"
    payload = b"fake-jpeg-bytes-voltbay"

    saved_key = await storage.put(key, payload, content_type="image/jpeg")
    assert saved_key == key
    assert await storage.exists(key) is True
    assert await storage.get(key) == payload

    with pytest.raises(StorageError):
        await storage.put("../../etc/passwd", b"nope")

    assert await storage.delete(key) is True
    assert await storage.exists(key) is False
