"""
Snapshot serving — authenticated endpoints.
Snapshots are stored OUTSIDE the public dir.

GET /snapshots/{filename}   — requires valid JWT (dashboard users)
PUT /snapshots/upload       — requires X-Service-Key (Jetson emitter)
"""

import os
from pathlib import Path

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import FileResponse

from app.auth import get_current_user
from app.models import User

router = APIRouter(prefix="/snapshots", tags=["snapshots"])

SNAPSHOT_DIR = Path(os.environ.get("SNAPSHOT_DIR", "/opt/pantau-apd/snapshots"))
_JETSON_SERVICE_KEY: str = os.environ.get("JETSON_SERVICE_KEY", "change-me-before-prod")


# ── PUT /snapshots/upload ─────────────────────────────────────────────────────

@router.put("/upload", status_code=201, summary="Upload snapshot from Jetson emitter")
async def upload_snapshot(
    request: Request,
    x_service_key: str = Header(..., alias="X-Service-Key"),
    x_filename: str = Header(..., alias="X-Filename"),
):
    """
    Receives a raw JPEG body streamed by the Jetson emitter.
    Authenticated with the static JETSON_SERVICE_KEY (not a user JWT).
    """
    if x_service_key != _JETSON_SERVICE_KEY:
        raise HTTPException(status_code=403, detail="Invalid service key.")

    # Sanitize filename — strip any directory component
    safe_name = Path(x_filename).name
    if not safe_name or not safe_name.endswith(".jpg"):
        raise HTTPException(status_code=422, detail="Filename must end in .jpg")

    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    dest = SNAPSHOT_DIR / safe_name

    body = await request.body()
    if not body:
        raise HTTPException(status_code=422, detail="Empty body.")

    dest.write_bytes(body)
    return {"snapshot_path": f"/snapshots/{safe_name}"}


# ── GET /snapshots/{filename} ─────────────────────────────────────────────────

@router.get("/{filename}")
async def serve_snapshot(
    filename: str,
    _: User = Depends(get_current_user),
):
    """
    Serve an annotated snapshot frame.
    Only accessible to authenticated users.
    Path traversal is prevented by resolving and checking the parent.
    """
    # Sanitize: prevent path traversal
    safe_name = Path(filename).name  # strips any directory component
    file_path = SNAPSHOT_DIR / safe_name

    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Snapshot tidak ditemukan.")

    return FileResponse(
        path=str(file_path),
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=300"},
    )
