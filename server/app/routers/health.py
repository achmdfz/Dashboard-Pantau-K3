"""
GET /health — public endpoint (no auth required)
"""

import time

from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import legacy_client
from app.db import get_db
from app.models import Camera
from app.schemas import HealthOut

router = APIRouter(tags=["health"])

# In-memory store: Jetson heartbeat writes here via internal call
# Shape: { "latency_ms": int, "last_seen": float (epoch) }
_jetson_heartbeat: dict = {}


def record_jetson_latency(latency_ms: int) -> None:
    """Called by violation ingest router each time Jetson posts."""
    _jetson_heartbeat["latency_ms"] = latency_ms
    _jetson_heartbeat["last_seen"] = time.time()


@router.get("/health", response_model=HealthOut)
async def health(request: Request, db: AsyncSession = Depends(get_db)):
    try:
        cams = await legacy_client.fetch_cameras()
        status_map = await legacy_client.fetch_camera_status_map()
        cameras_total = len(cams)
        cameras_online = sum(1 for c in cams if status_map.get(c["id"], "online") != "offline")
        system_status = "healthy"
    except legacy_client.LegacyUnavailable:
        try:
            result = await db.execute(
                select(
                    func.count(Camera.id).label("total"),
                    func.count(Camera.id).filter(Camera.status != "offline").label("online"),
                )
            )
            row = result.one()
            cameras_total: int = row.total or 0
            cameras_online: int = row.online or 0
            system_status = "healthy"
        except Exception:
            cameras_total = 0
            cameras_online = 0
            system_status = "error"

    uptime = int(time.time() - getattr(request.app.state, "start_time", time.time()))

    # Jetson latency: use last heartbeat if recent (<60s), else None
    latency_ms = None
    last_seen = _jetson_heartbeat.get("last_seen")
    if last_seen and (time.time() - last_seen) < 60:
        latency_ms = _jetson_heartbeat.get("latency_ms")

    return HealthOut(
        status=system_status,
        jetson_latency_ms=latency_ms,
        cameras_online=cameras_online,
        cameras_total=cameras_total,
        uptime_seconds=uptime,
    )
