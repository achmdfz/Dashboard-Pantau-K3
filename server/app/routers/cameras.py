"""
Camera CRUD endpoints.
GET  /cameras
GET  /cameras/:id
POST /cameras          (admin)
PATCH /cameras/:id     (admin)
DELETE /cameras/:id    (admin)
PUT  /cameras/:id/rules  (admin | manager)
"""

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app import legacy_client
from app.auth import audit, get_current_user, require_admin, require_manager
from app.db import get_db
from app.models import Camera, User
from app.schemas import CameraCreate, CameraOut, CameraRulesUpdate, CameraUpdate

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
    )


async def _list_cameras_from_local_db(db: AsyncSession) -> list[CameraOut]:
    result = await db.execute(select(Camera).order_by(Camera.id))
    return [_to_out(c) for c in result.scalars().all()]


# ── GET /cameras ──────────────────────────────────────────────────────────────

@router.get("", response_model=list[CameraOut])
async def list_cameras(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    try:
        cams = await legacy_client.fetch_cameras()
        status_map = await legacy_client.fetch_camera_status_map()
        return [
            CameraOut(status=status_map.get(c["id"], "online"), **c)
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
            return CameraOut(status=status_map.get(camera_id, "online"), **match)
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

    cam = Camera(
        id=payload.id,
        name=payload.name,
        location=payload.location,
        rtsp=payload.rtsp,
        status="offline",
        fps=0,
        latency_ms=None,
        required_classes=payload.required_classes,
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
    cam = await db.get(Camera, camera_id)
    if cam is None:
        raise HTTPException(status_code=404, detail="Kamera tidak ditemukan.")

    cam.required_classes = payload.required_classes
    await audit(
        db, current_user, "rules.update",
        target=camera_id,
        details={"required_classes": payload.required_classes},
    )
    await db.commit()
    return {"camera_id": camera_id, "required_classes": payload.required_classes}
