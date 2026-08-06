"""
One-shot RTSP frame grab — used to seed a camera's ROI reference snapshot
the moment it's added, so an admin doesn't have to wait for the first real
violation before they can calibrate the ROI polygon.

Best-effort only: camera creation must never fail or hang because a stream
is unreachable, so every failure mode here returns None rather than raising.
"""

import asyncio
import logging
import os
from pathlib import Path
from typing import Optional

import cv2

logger = logging.getLogger(__name__)

SNAPSHOT_DIR = Path(os.environ.get("SNAPSHOT_DIR", "/opt/pantau-apd/snapshots"))
_CAPTURE_TIMEOUT_SEC = 6.0
# Passed into the VideoCapture constructor, not .set() after — the FFmpeg
# backend's connect happens synchronously inside the constructor, so
# .set(CAP_PROP_OPEN_TIMEOUT_MSEC) after the fact is too late and gets
# ignored (confirmed in testing: it silently fell back to a hardcoded ~30s
# internal default instead of honoring a shorter one).
_OPEN_TIMEOUT_MSEC = 4000
_READ_TIMEOUT_MSEC = 4000


def _grab_frame_sync(rtsp_url: str, dest_path: Path) -> bool:
    cap = cv2.VideoCapture(
        rtsp_url,
        cv2.CAP_FFMPEG,
        [
            cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, _OPEN_TIMEOUT_MSEC,
            cv2.CAP_PROP_READ_TIMEOUT_MSEC, _READ_TIMEOUT_MSEC,
        ],
    )
    if not cap.isOpened():
        cap.release()
        return False

    ok, frame = cap.read()
    cap.release()
    if not ok or frame is None:
        return False

    dest_path.parent.mkdir(parents=True, exist_ok=True)
    return bool(cv2.imwrite(str(dest_path), frame, [cv2.IMWRITE_JPEG_QUALITY, 85]))


async def capture_reference_frame(rtsp_url: str, camera_id: str) -> Optional[str]:
    """Grabs a single frame from rtsp_url and saves it under SNAPSHOT_DIR.
    Returns the '/snapshots/...' path (same shape as Violation.snapshot_path)
    on success, or None on any failure/timeout — callers should treat None
    as "no reference snapshot yet", not an error."""
    if not rtsp_url or not rtsp_url.strip():
        return None

    filename = f"reference_{camera_id}.jpg"
    dest_path = SNAPSHOT_DIR / filename

    try:
        ok = await asyncio.wait_for(
            asyncio.to_thread(_grab_frame_sync, rtsp_url, dest_path),
            timeout=_CAPTURE_TIMEOUT_SEC,
        )
    except asyncio.TimeoutError:
        logger.warning(f"[rtsp_capture] Timed out grabbing reference frame from {rtsp_url}")
        return None
    except Exception as exc:
        logger.warning(f"[rtsp_capture] Failed to grab reference frame from {rtsp_url}: {exc}")
        return None

    if not ok:
        logger.info(f"[rtsp_capture] No frame captured for {camera_id} ({rtsp_url}) — stream unreachable")
        return None

    return f"/snapshots/{filename}"
