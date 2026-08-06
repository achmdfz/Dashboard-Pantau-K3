"""
Violation emitter — batches detections and POSTs to the FastAPI server.

Algorithm per camera:
  1. Maintain a rolling window of BATCH_WINDOW_SEC seconds of detections.
  2. Only emit a violation event if the same violation class appears in
     ≥ MIN_VIOLATION_FRAMES consecutive frames within the window.
  3. When emitting: save annotated JPEG snapshot to staging dir, upload to
     server, then POST violation record.
  4. After emitting, cooldown BATCH_WINDOW_SEC before emitting again for
     the same camera (avoid storm of identical events).
"""

import json
import logging
import os
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

import cv2
import requests

from config import (
    BATCH_WINDOW_SEC,
    JETSON_SERVICE_KEY,
    MIN_VIOLATION_FRAMES,
    SERVER_URL,
    SNAPSHOT_QUALITY,
    SNAPSHOT_STAGING_DIR,
    VIOLATION_CLASSES,
)
from detector import Detection, draw_detections

logger = logging.getLogger(__name__)

SNAPSHOT_STAGING_DIR.mkdir(parents=True, exist_ok=True)


class ViolationEmitter:
    """
    Collects inference results per camera and emits violation events when
    the detection is stable enough to be real (not a single noisy frame).
    """

    def __init__(self) -> None:
        # camera_id → deque of (timestamp, list[Detection])
        self._windows: dict[str, deque] = defaultdict(lambda: deque())
        # camera_id → epoch time of last emission (for cooldown)
        self._last_emit: dict[str, float] = {}
        # HTTP session — reused across requests
        self._session = requests.Session()
        self._session.headers.update({
            "X-Service-Key": JETSON_SERVICE_KEY,
            "Content-Type": "application/json",
        })

    def push(
        self,
        camera_id: str,
        frame: "np.ndarray",  # type: ignore[name-defined]
        detections: list[Detection],
        fps_measured: float,
    ) -> None:
        """
        Add a new inference result to the window for camera_id.
        Called once per inferred frame.
        """
        now = time.time()
        window = self._windows[camera_id]
        window.append((now, detections))

        # Prune entries older than BATCH_WINDOW_SEC
        while window and (now - window[0][0]) > BATCH_WINDOW_SEC:
            window.popleft()

        # Check if we are in cooldown
        if (now - self._last_emit.get(camera_id, 0)) < BATCH_WINDOW_SEC:
            return

        # Count consecutive frames per violation class
        violation_frame_counts: dict[str, int] = defaultdict(int)
        for _, dets in window:
            seen_in_frame = {d.class_name for d in dets if d.is_violation}
            for cls in seen_in_frame:
                violation_frame_counts[cls] += 1

        # Stable violations = present in ≥ MIN_VIOLATION_FRAMES within the window
        stable_violations = [
            cls for cls, cnt in violation_frame_counts.items()
            if cnt >= MIN_VIOLATION_FRAMES
        ]

        if not stable_violations:
            return

        # ── Emit ──────────────────────────────────────────────────────────────
        self._last_emit[camera_id] = now

        # Annotate and save snapshot
        snapshot_path: Optional[str] = None
        try:
            violation_dets = [d for d in detections if d.class_name in stable_violations]
            annotated = draw_detections(frame, violation_dets)
            fname = f"violation_{camera_id}_{int(now * 1000)}.jpg"
            local_path = SNAPSHOT_STAGING_DIR / fname
            cv2.imwrite(str(local_path), annotated, [cv2.IMWRITE_JPEG_QUALITY, SNAPSHOT_QUALITY])
            snapshot_path = self._upload_snapshot(local_path, fname)
            local_path.unlink(missing_ok=True)
        except Exception as e:
            logger.warning(f"[emitter] Snapshot failed for {camera_id}: {e}")

        # Confidence = max confidence among stable violation detections
        conf = max(
            (d.confidence for d in detections if d.class_name in stable_violations),
            default=0.5,
        )

        self._post_violation(
            camera_id=camera_id,
            missing_apd=stable_violations,
            confidence=conf,
            snapshot_path=snapshot_path,
            fps_measured=fps_measured,
        )

    def _upload_snapshot(self, local_path: Path, filename: str) -> Optional[str]:
        """Upload snapshot file to server. Returns relative path or None on failure."""
        url = f"{SERVER_URL}/snapshots/upload"
        try:
            with open(local_path, "rb") as f:
                resp = self._session.put(url, data=f, headers={"Content-Type": "image/jpeg",
                                                                "X-Filename": filename})
            if resp.ok:
                return f"/snapshots/{filename}"
            logger.warning(f"[emitter] Snapshot upload failed: {resp.status_code}")
        except Exception as e:
            logger.warning(f"[emitter] Snapshot upload error: {e}")
        return None

    def _post_violation(
        self,
        camera_id: str,
        missing_apd: list[str],
        confidence: float,
        snapshot_path: Optional[str],
        fps_measured: float,
    ) -> None:
        url = f"{SERVER_URL}/violations/ingest"
        payload = {
            "events": [
                {
                    "camera_id": camera_id,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "missing_apd": missing_apd,
                    "confidence": round(confidence, 4),
                    "snapshot_path": snapshot_path,
                }
            ]
        }
        # Send measured FPS + latency in headers for health endpoint
        latency_ms = int((1.0 / max(fps_measured, 0.1)) * 1000)
        try:
            resp = self._session.post(
                url,
                data=json.dumps(payload),
                headers={"X-Jetson-Latency-Ms": str(latency_ms)},
                timeout=5,
            )
            if resp.ok:
                logger.info(
                    f"[emitter] {camera_id} → violation emitted: {missing_apd} "
                    f"conf={confidence:.0%} snapshot={snapshot_path}"
                )
            else:
                logger.warning(f"[emitter] Ingest HTTP {resp.status_code}: {resp.text[:200]}")
        except Exception as e:
            logger.warning(f"[emitter] Ingest request failed: {e}")
