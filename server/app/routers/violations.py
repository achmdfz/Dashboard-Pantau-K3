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

from app import legacy_client
from app.auth import get_current_user
from app.db import get_db
from app.models import Camera, User, Violation
from app.routers.health import record_jetson_latency
from app.schemas import (
    EdgePayloadSchema,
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
    try:
        rows = await legacy_client.fetch_violations(limit=500)
        if camera_id:
            rows = [r for r in rows if r["camera_id"] == camera_id]
        if location and location not in ("Semua", ""):
            rows = [r for r in rows if r["location"] == location]
        if class_name:
            rows = [r for r in rows if class_name in r["missing_apd"]]
        if date_from:
            df = datetime.fromisoformat(date_from)
            if df.tzinfo is None:
                df = df.replace(tzinfo=timezone.utc)
            rows = [r for r in rows if r["timestamp"] >= df]
        if date_to:
            dt_ = datetime.fromisoformat(date_to)
            if dt_.tzinfo is None:
                dt_ = dt_.replace(tzinfo=timezone.utc)
            rows = [r for r in rows if r["timestamp"] <= dt_]
        rows.sort(key=lambda r: r["timestamp"], reverse=True)
        total = len(rows)
        page = rows[offset:offset + limit]
        return ViolationListOut(
            items=[ViolationOut(**r) for r in page],
            total=total,
        )
    except legacy_client.LegacyUnavailable:
        pass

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
    try:
        rows = await legacy_client.fetch_violations(limit=limit)
        rows.sort(key=lambda r: r["timestamp"], reverse=True)
        return [ViolationOut(**r) for r in rows[:limit]]
    except legacy_client.LegacyUnavailable:
        pass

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


# ── POST /violations/edge-ingest ──────────────────────────────────────────────
# New per-event contract posted by the Jetson (EdgePayloadSchema).
# Authenticated with the same static service key as the legacy endpoint.
# Translates the friend-style payload into a Violation row that matches the
# legacy FE contract, so the React frontend needs no changes.

@router.post("/edge-ingest", status_code=status.HTTP_201_CREATED)
async def ingest_edge_payload(
    payload: EdgePayloadSchema,
    x_service_key: str = Header(..., alias="X-Service-Key"),
    x_jetson_latency_ms: Optional[int] = Header(None, alias="X-Jetson-Latency-Ms"),
    db: AsyncSession = Depends(get_db),
):
    if x_service_key != _JETSON_SERVICE_KEY:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid service key.")

    if x_jetson_latency_ms is not None:
        record_jetson_latency(x_jetson_latency_ms)

    # Resolve camera (skip silently if unknown so a stale Jetson doesn't bring things down)
    cam_result = await db.execute(select(Camera).where(Camera.id == payload.camera_id))
    cam: Optional[Camera] = cam_result.scalar_one_or_none()
    if cam is None:
        return {"created": 0, "reason": "unknown_camera"}

    # Map EdgePayloadSchema → legacy Violation row
    #   violations        → missing_apd
    #   confidence_scores → average, with sane fallback if dict is empty
    #   image_filename    → snapshot_path (served via /snapshots/...)
    if payload.confidence_scores:
        avg_conf = sum(payload.confidence_scores.values()) / len(payload.confidence_scores)
    else:
        avg_conf = 0.5

    snapshot_path = f"/snapshots/{payload.image_filename}" if payload.image_filename else None

    v = Violation(
        camera_id=payload.camera_id,
        timestamp=payload.timestamp,
        missing_apd=payload.violations,
        confidence=avg_conf,
        snapshot_path=snapshot_path,
    )
    db.add(v)

    # Mark camera as 'violation' if there are active violations
    if cam.status != "violation":
        cam.status = "violation"

    await db.commit()
    return {"created": 1, "track_id": payload.track_id, "roi_active": payload.roi_active}
