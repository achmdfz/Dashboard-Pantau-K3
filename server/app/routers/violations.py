"""
Violation endpoints.
GET  /violations          - paginated with filters
GET  /violations/recent   - returns raw array (FE contract)
POST /violations/ingest   - Jetson batch ingest (service key auth)
"""

import os
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Camera, User, Violation
from app.routers.health import record_jetson_latency
from app.schemas import (
    ViolationBatchIngest,
    ViolationListOut,
    ViolationOut,
)

router = APIRouter(prefix="/violations", tags=["violations"])

# Static service key for Jetson → Server ingest (not user JWT)
_JETSON_SERVICE_KEY: str = os.environ.get("JETSON_SERVICE_KEY", "change-me-before-prod")


def _violation_to_out(v: Violation, cam: Camera) -> ViolationOut:
    return ViolationOut(
        id=v.id,
        camera_id=v.camera_id,
        camera_name=cam.name,
        location=cam.location,
        timestamp=v.timestamp,
        missing_apd=v.missing_apd or [],
        snapshot_path=v.snapshot_path,
        confidence=v.confidence,
    )


# ── GET /violations ───────────────────────────────────────────────────────────

@router.get("", response_model=ViolationListOut)
async def list_violations(
    limit: int = Query(20, ge=1, le=200),
    offset: int = Query(0, ge=0),
    camera_id: Optional[str] = Query(None),
    location: Optional[str] = Query(None),
    class_name: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    # Build base query with camera join for name + location
    stmt = (
        select(Violation, Camera)
        .join(Camera, Violation.camera_id == Camera.id)
        .order_by(Violation.timestamp.desc())
    )

    if camera_id:
        stmt = stmt.where(Violation.camera_id == camera_id)
    if location and location != "Semua":
        stmt = stmt.where(Camera.location == location)
    if class_name:
        # JSONB containment: filter violations that include class_name
        stmt = stmt.where(Violation.missing_apd.contains([class_name]))
    if date_from:
        stmt = stmt.where(Violation.timestamp >= date_from)
    if date_to:
        stmt = stmt.where(Violation.timestamp <= date_to)

    # Total count (same filters, no pagination)
    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_result = await db.execute(count_stmt)
    total: int = total_result.scalar_one()

    # Paginated rows
    rows_result = await db.execute(stmt.offset(offset).limit(limit))
    rows = rows_result.all()

    items = [_violation_to_out(v, cam) for v, cam in rows]
    return ViolationListOut(items=items, total=total)


# ── GET /violations/recent ────────────────────────────────────────────────────
# Returns raw array (not wrapped) — FE contract

@router.get("/recent", response_model=list[ViolationOut])
async def recent_violations(
    limit: int = Query(15, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    stmt = (
        select(Violation, Camera)
        .join(Camera, Violation.camera_id == Camera.id)
        .order_by(Violation.timestamp.desc())
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    return [_violation_to_out(v, cam) for v, cam in rows]


# ── POST /violations/ingest ───────────────────────────────────────────────────
# Jetson-only endpoint, authenticated with a static service key.
# Accepts a batch of violation events.

@router.post("/ingest", status_code=status.HTTP_201_CREATED)
async def ingest_violations(
    payload: ViolationBatchIngest,
    x_service_key: str = Header(..., alias="X-Service-Key"),
    x_jetson_latency_ms: Optional[int] = Header(None, alias="X-Jetson-Latency-Ms"),
    db: AsyncSession = Depends(get_db),
):
    if x_service_key != _JETSON_SERVICE_KEY:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid service key.")

    if x_jetson_latency_ms is not None:
        record_jetson_latency(x_jetson_latency_ms)

    # Resolve camera IDs in a single query
    camera_ids = list({e.camera_id for e in payload.events})
    cam_result = await db.execute(select(Camera).where(Camera.id.in_(camera_ids)))
    cameras = {c.id: c for c in cam_result.scalars().all()}

    created = 0
    for event in payload.events:
        if event.camera_id not in cameras:
            continue  # unknown camera — skip silently
        v = Violation(
            camera_id=event.camera_id,
            timestamp=event.timestamp,
            missing_apd=event.missing_apd,
            confidence=event.confidence,
            snapshot_path=event.snapshot_path,
        )
        db.add(v)
        # Mark camera as 'violation' if there are active violations
        cam = cameras[event.camera_id]
        if cam.status != "violation":
            cam.status = "violation"
        created += 1

    await db.commit()
    return {"created": created}
