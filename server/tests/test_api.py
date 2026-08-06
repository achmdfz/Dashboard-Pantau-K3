"""
Basic API tests using FastAPI's TestClient.
Run: pytest tests/ -v
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app, raise_server_exceptions=False)


# ── Health ────────────────────────────────────────────────────────────────────

def test_health_is_public():
    """GET /health must work without auth."""
    r = client.get("/health")
    assert r.status_code == 200
    data = r.json()
    assert "status" in data
    assert "cameras_online" in data
    assert "cameras_total" in data
    assert "uptime_seconds" in data


# ── Auth ──────────────────────────────────────────────────────────────────────

def test_login_wrong_password():
    r = client.post("/auth/login", json={"username": "admin", "password": "wrong"})
    assert r.status_code == 401


def test_login_unknown_user():
    r = client.post("/auth/login", json={"username": "nobody", "password": "x"})
    assert r.status_code == 401


def test_cameras_requires_auth():
    r = client.get("/cameras")
    assert r.status_code == 401


def test_violations_requires_auth():
    r = client.get("/violations")
    assert r.status_code == 401


def test_analytics_requires_auth():
    r = client.get("/analytics/violations-by-class")
    assert r.status_code == 401


def test_snapshots_requires_auth():
    r = client.get("/snapshots/test.jpg")
    assert r.status_code == 401


# ── Ingest service key ────────────────────────────────────────────────────────

def test_ingest_rejects_bad_key():
    r = client.post(
        "/violations/ingest",
        json={"events": []},
        headers={"X-Service-Key": "wrong-key"},
    )
    assert r.status_code == 403
