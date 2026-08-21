"""
One-shot RTSP frame grab — used to seed a camera's ROI reference snapshot
the moment it's added, so an admin doesn't have to wait for the first real
violation before they can calibrate the ROI polygon.

Also exposes a continuous MJPEG stream generator that wraps ffmpeg's stdout
so the browser can render RTSP via a plain <img src> tag.

Best-effort only: camera creation must never fail or hang because a stream
is unreachable, so every failure mode here returns None rather than raising.
"""

import asyncio
import logging
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Iterator, Optional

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


# ── Continuous MJPEG stream ────────────────────────────────────────────────────
# We spawn ffmpeg with the mpjpeg muxer, which already frames each JPEG
# with our boundary and writes a valid multipart/x-mixed-replace body to
# stdout. We forward the bytes verbatim; the browser's <img> tag handles
# the rest. Same-LAN deployment → low latency (≈200-500ms at 640px) with
# zero new frontend deps.

MJPEG_BOUNDARY = b"frame"
_STREAM_WIDTH = "640"
_STREAM_MAX_SECONDS = 300  # 5 min cap per request — prevents zombie subprocesses
_FRAME_LOG_INTERVAL_SEC = 30.0


class FFmpegMissingError(RuntimeError):
    """Raised when the ffmpeg binary isn't on PATH. Caller turns this into 503."""


def _ffmpeg_path() -> str:
    path = shutil.which("ffmpeg")
    if not path:
        raise FFmpegMissingError("ffmpeg binary not found on server PATH")
    return path


def _iter_mjpeg_chunks(rtsp_url: str) -> Iterator[bytes]:
    """Blocking generator: spawns ffmpeg with the mpjpeg muxer, which already
    frames each JPEG with a multipart boundary. We just forward its stdout
    chunks verbatim to the client. Ends when the stream stops, the client
    disconnects (BrokenPipeError), or the 5-min safety cap fires."""
    ffmpeg = _ffmpeg_path()
    cmd = [
        ffmpeg,
        "-rtsp_transport", "tcp",
        "-i", rtsp_url,
        "-f", "mpjpeg",
        "-q:v", "5",
        "-vf", f"scale={_STREAM_WIDTH}:-1",
        "-an",
        "-boundary_tag", MJPEG_BOUNDARY.decode(),
        "-",
    ]
    started = time.monotonic()
    last_log = started
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        bufsize=0,
    )
    try:
        while True:
            if time.monotonic() - started > _STREAM_MAX_SECONDS:
                logger.info(f"[rtsp_capture] Stream cap {_STREAM_MAX_SECONDS}s reached, killing ffmpeg")
                break
            chunk = proc.stdout.read(8192)
            if not chunk:
                # EOF: ffmpeg exited or was killed.
                break
            yield chunk
            now = time.monotonic()
            if now - last_log > _FRAME_LOG_INTERVAL_SEC:
                logger.debug(f"[rtsp_capture] Stream {rtsp_url} alive after {int(now - started)}s")
                last_log = now
    finally:
        if proc.poll() is None:
            try:
                proc.terminate()
                proc.wait(timeout=2)
            except Exception:
                proc.kill()


def is_ffmpeg_available() -> bool:
    try:
        _ffmpeg_path()
        return True
    except FFmpegMissingError:
        return False


def stream_frames(rtsp_url: str) -> Iterator[bytes]:
    """Public entry point used by the /cameras/{id}/stream route. Wraps
    _iter_mjpeg_chunks in a try/except so a broken pipe (client disconnect)
    doesn't bubble up as a 500."""
    if not rtsp_url or not rtsp_url.strip():
        raise FFmpegMissingError("RTSP URL is empty")
    try:
        yield from _iter_mjpeg_chunks(rtsp_url)
    except (BrokenPipeError, ConnectionResetError):
        logger.info(f"[rtsp_capture] Client disconnected from stream {rtsp_url}")
