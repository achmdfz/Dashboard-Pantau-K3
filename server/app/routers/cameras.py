"""
Camera CRUD endpoints.
GET  /cameras
GET  /cameras/:id
POST /cameras          (admin)
PATCH /cameras/:id     (admin)
DELETE /cameras/:id    (admin)
PUT  /cameras/:id/rules  (admin | manager)
PUT  /cameras/:id/roi    (admin | manager)
GET  /cameras/:id/stream (any authenticated)
"""

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import legacy_client, rtsp_capture
from app.auth import audit, get_current_user, require_admin, require_manager
from app.db import get_db
from app.models import Camera, User
from app.schemas import (
    CameraCreate, CameraOut, CameraRoiUpdate, CameraRulesUpdate, CameraUpdate,
    ToggleAIPayload, SchedulePayload,
)

router = APIRouter(prefix="/cameras", tags=["cameras"])


def _to_out(cam: Camera) -> CameraOut:
    return CameraOut(
        id=cam.id,
        name=cam.name,
        location=cam.location,
        rtsp=cam.rtsp,
        status=cam.status,
        fps=cam.fps,
        latency_ms=cam.latency_ms,
        required_classes=cam.required_classes or [],
        roi_polygon=cam.roi_polygon,
        roi_active=cam.roi_active,
        roi_frame_width=cam.roi_frame_width,
        roi_frame_height=cam.roi_frame_height,
        reference_snapshot=cam.reference_snapshot,
        is_ai_active=cam.is_ai_active,
        ai_schedule=cam.ai_schedule,
    )


async def _list_cameras_from_local_db(db: AsyncSession) -> list[CameraOut]:
    result = await db.execute(select(Camera).order_by(Camera.id))
    return [_to_out(c) for c in result.scalars().all()]


async def _get_or_create_local_camera(camera_id: str, db: AsyncSession) -> Camera:
    """Rules/ROI config is local-only — the legacy system has no concept of
    either. Most real cameras only exist as rows in the legacy system, not
    the local DB, so the first time an admin configures rules/ROI for one
    we create a shell local row (seeded from the legacy camera's own
    metadata) to hold that config.

    If the legacy backend is unreachable OR doesn't list this camera_id
    (e.g. it uses a different id format), we still create a minimal shell
    so that ROI / rules can be persisted. This prevents the 404 cascade
    that caused the frontend's last fallback to fail.
    """
    cam = await db.get(Camera, camera_id)
    if cam is not None:
        return cam

    # Try to seed the shell from legacy metadata (best-effort).
    match: dict | None = None
    try:
        legacy_cams = await legacy_client.fetch_cameras()
        match = next((c for c in legacy_cams if c["id"] == camera_id), None)
    except legacy_client.LegacyUnavailable:
        pass

    cam = Camera(
        id=camera_id,
        name=match["name"] if match else camera_id,
        location=match["location"] if match else "Unknown",
        rtsp=match.get("rtsp") if match else None,
        status="online",
        fps=0,
        latency_ms=None,
        required_classes=match["required_classes"] if match else [],
    )
    db.add(cam)
    await db.flush()
    return cam


_LOCAL_OVERRIDE_FIELDS = (
    "name", "location", "rtsp", "required_classes",
    "roi_polygon", "roi_active", "roi_frame_width", "roi_frame_height",
    "reference_snapshot", "is_ai_active", "ai_schedule",
)


def _merge_local_override(legacy_cam: dict, local: Camera | None) -> dict:
    """Rules/ROI (and any admin edits) live only in the local DB — overlay
    them on top of the legacy camera's base data when present."""
    if local is None:
        return legacy_cam
    merged = dict(legacy_cam)
    for field in _LOCAL_OVERRIDE_FIELDS:
        value = getattr(local, field)
        if value is not None:
            merged[field] = value
    return merged


# ── GET /cameras ──────────────────────────────────────────────────────────────

@router.get("", response_model=list[CameraOut])
async def list_cameras(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        cams = await legacy_client.fetch_cameras()
        status_map = await legacy_client.fetch_camera_status_map()
        local_rows = (await db.execute(select(Camera))).scalars().all()
        local_by_id = {c.id: c for c in local_rows}
        return [
            CameraOut(
                status=status_map.get(c["id"], "online"),
                **_merge_local_override(c, local_by_id.get(c["id"])),
            )
            for c in cams
        ]
    except legacy_client.LegacyUnavailable:
        return await _list_cameras_from_local_db(db)


# ── GET /cameras/:id ──────────────────────────────────────────────────────────

@router.get("/{camera_id}", response_model=CameraOut)
async def get_camera(
    camera_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        cams = await legacy_client.fetch_cameras()
        match = next((c for c in cams if c["id"] == camera_id), None)
        if match is not None:
            status_map = await legacy_client.fetch_camera_status_map()
            local = await db.get(Camera, camera_id)
            return CameraOut(
                status=status_map.get(camera_id, "online"),
                **_merge_local_override(match, local),
            )
        # Not in the legacy system — might be a locally-added camera, fall through.
    except legacy_client.LegacyUnavailable:
        pass

    cam = await db.get(Camera, camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")
    return _to_out(cam)


# ── POST /cameras ─────────────────────────────────────────────────────────────

@router.post("", response_model=CameraOut, status_code=status.HTTP_201_CREATED)
async def create_camera(
    payload: CameraCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    existing = await db.get(Camera, payload.id)
    if existing:
        raise HTTPException(status_code=409, detail=f"ID kamera '{payload.id}' sudah ada.")

    # Best-effort: grab one frame from the RTSP stream now so the ROI editor
    # has something to calibrate against immediately, instead of waiting for
    # the first violation snapshot. Never blocks/fails camera creation.
    reference_snapshot = None
    if payload.rtsp:
        reference_snapshot = await rtsp_capture.capture_reference_frame(payload.rtsp, payload.id)

    cam = Camera(
        id=payload.id,
        name=payload.name,
        location=payload.location,
        rtsp=payload.rtsp,
        status="offline",
        fps=0,
        latency_ms=None,
        required_classes=payload.required_classes,
        reference_snapshot=reference_snapshot,
    )
    db.add(cam)
    await audit(db, current_user, "camera.add", target=cam.id, details={"name": cam.name})
    await db.commit()
    await db.refresh(cam)
    return _to_out(cam)


# ── PATCH /cameras/:id ────────────────────────────────────────────────────────

@router.patch("/{camera_id}", response_model=CameraOut)
async def update_camera(
    camera_id: str,
    payload: CameraUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    cam = await db.get(Camera, camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")

    changes = payload.model_dump(exclude_none=True)
    for field, value in changes.items():
        setattr(cam, field, value)

    await audit(db, current_user, "camera.update", target=camera_id, details=changes)
    await db.commit()
    await db.refresh(cam)
    return _to_out(cam)


# ── DELETE /cameras/:id ───────────────────────────────────────────────────────

@router.delete("/{camera_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_camera(
    camera_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    cam = await db.get(Camera, camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")

    await audit(db, current_user, "camera.delete", target=camera_id, details={"name": cam.name})
    await db.delete(cam)
    await db.commit()


# ── PUT /cameras/:id/rules ────────────────────────────────────────────────────

@router.put("/{camera_id}/rules", response_model=dict)
async def update_camera_rules(
    camera_id: str,
    payload: CameraRulesUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    cam = await _get_or_create_local_camera(camera_id, db)

    cam.required_classes = payload.required_classes
    await audit(
        db, current_user, "rules.update",
        target=camera_id,
        details={"required_classes": payload.required_classes},
    )
    await db.commit()
    return {"camera_id": camera_id, "required_classes": payload.required_classes}


# ── PUT /cameras/:id/roi ──────────────────────────────────────────────────────

@router.put("/{camera_id}/roi", response_model=dict)
async def update_camera_roi(
    camera_id: str,
    payload: CameraRoiUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    cam = await _get_or_create_local_camera(camera_id, db)

    cam.roi_polygon = payload.roi_polygon
    # Auto-activate when a valid polygon (>=3 points) is supplied; honour explicit False override.
    polygon_valid = isinstance(payload.roi_polygon, list) and len(payload.roi_polygon) >= 3
    cam.roi_active = bool(payload.roi_active) or polygon_valid
    cam.roi_frame_width = payload.frame_width
    cam.roi_frame_height = payload.frame_height
    await audit(
        db, current_user, "roi.update",
        target=camera_id,
        details={"roi_active": payload.roi_active, "points": len(payload.roi_polygon)},
    )
    await db.commit()
    return {
        "camera_id": camera_id,
        "roi_polygon": payload.roi_polygon,
        "roi_active": payload.roi_active,
        "frame_width": payload.frame_width,
        "frame_height": payload.frame_height,
    }


# ── PUT /cameras/:id/ai-status ────────────────────────────────────────────────

@router.put("/{camera_id}/ai-status", response_model=dict)
async def toggle_ai_status(
    camera_id: str,
    payload: ToggleAIPayload,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    cam = await _get_or_create_local_camera(camera_id, db)

    cam.is_ai_active = payload.is_active
    await audit(
        db, current_user, "ai.toggle",
        target=camera_id,
        details={"is_active": payload.is_active},
    )
    await db.commit()
    return {"camera_id": camera_id, "is_ai_active": payload.is_active}


# ── PUT /cameras/:id/schedule ─────────────────────────────────────────────────

@router.put("/{camera_id}/schedule", response_model=dict)
async def update_schedule(
    camera_id: str,
    payload: SchedulePayload,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    cam = await _get_or_create_local_camera(camera_id, db)

    cam.ai_schedule = payload.model_dump()
    await audit(
        db, current_user, "schedule.update",
        target=camera_id,
        details=payload.model_dump(),
    )
    await db.commit()
    return {"camera_id": camera_id, "schedule": payload.model_dump()}


# ── DELETE /cameras/:id/roi ───────────────────────────────────────────────────

@router.delete("/{camera_id}/roi", response_model=dict)
async def delete_camera_roi(
    camera_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_manager),
):
    cam = await _get_or_create_local_camera(camera_id, db)

    cam.roi_polygon = None
    cam.roi_active = False
    cam.roi_frame_width = None
    cam.roi_frame_height = None
    await audit(
        db, current_user, "roi.delete",
        target=camera_id,
    )
    await db.commit()
    return {"camera_id": camera_id, "roi_active": False, "roi_polygon": None}


# ── GET /cameras/:id/stream ───────────────────────────────────────────────────

@router.get("/{camera_id}/stream")
async def stream_camera(
    camera_id: str,
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """Stream the camera's RTSP feed as multipart MJPEG so a browser can
    render it via <img src>. Resolves the RTSP URL the same way GET /:id
    does (legacy first, then local override) so admin RTSP edits via the
    legacy PUT are honored immediately on the next refresh."""
    if not rtsp_capture.is_ffmpeg_available():
        raise HTTPException(
            status_code=503,
            detail="Server ffmpeg binary not found; cannot transcode RTSP.",
        )

    rtsp_url: str | None = None
    try:
        cams = await legacy_client.fetch_cameras()
        match = next((c for c in cams if c["id"] == camera_id), None)
        if match is not None:
            local = await db.get(Camera, camera_id)
            merged = _merge_local_override(match, local)
            rtsp_url = merged.get("rtsp")
    except legacy_client.LegacyUnavailable:
        pass

    if not rtsp_url:
        local = await db.get(Camera, camera_id)
        if local is not None:
            rtsp_url = local.rtsp

    if not rtsp_url:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan atau belum ada RTSP URL.")
    if not rtsp_url.strip().lower().startswith(("rtsp://", "rtsps://")):
        raise HTTPException(status_code=400, detail="RTSP URL tidak valid.")

    return StreamingResponse(
        rtsp_capture.stream_frames(rtsp_url),
        media_type=f"multipart/x-mixed-replace; boundary={rtsp_capture.MJPEG_BOUNDARY.decode()}",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "X-Accel-Buffering": "no",  # tell nginx (if any) not to buffer
        },
    )
