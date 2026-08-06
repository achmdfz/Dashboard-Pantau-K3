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
    INGEST_MODE,
    JETSON_SERVICE_KEY,
    MIN_VIOLATION_FRAMES,
    SERVER_URL,
    SNAPSHOT_QUALITY,
    SNAPSHOT_STAGING_DIR,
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
        roi_active: bool = True,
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

        # Count consecutive frames per (track_id, violation class) pair.
        # This lets us emit once per *person* violating, not once per frame.
        pair_counts: dict[tuple[int, str], int] = defaultdict(int)
        pair_confidences: dict[tuple[int, str], list[float]] = defaultdict(list)

        for _, dets in window:
            seen_per_track: dict[int, set[str]] = defaultdict(set)
            for d in dets:
                if not d.is_violation:
                    continue
                tid = int(d.track_id or 0)
                if d.class_name in seen_per_track[tid]:
                    continue  # de-dupe per-frame
                seen_per_track[tid].add(d.class_name)
                pair_counts[(tid, d.class_name)] += 1
                pair_confidences[(tid, d.class_name)].append(d.confidence)

        # Stable violations = pair present in ≥ MIN_VIOLATION_FRAMES within the window
        stable_pairs = [
            (tid, cls)
            for (tid, cls), cnt in pair_counts.items()
            if cnt >= MIN_VIOLATION_FRAMES
        ]

        if not stable_pairs:
            return

        # ── Emit one edge payload per (track_id, violation) pair ──────────────
        self._last_emit[camera_id] = now

        # Aggregate by track_id, since each track_id produces ONE payload
        # with possibly multiple missing_apd items.
        by_track: dict[int, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
        for tid, cls in stable_pairs:
            by_track[tid][cls].extend(pair_confidences[(tid, cls)])

        # Use the latest detected frame for snapshot annotation
        for track_id, classes in by_track.items():
            violations = list(classes.keys())
            confidence_scores = {
                cls: round(sum(confs) / len(confs), 4)
                for cls, confs in classes.items()
            }

            # Annotate and save snapshot
            image_filename: Optional[str] = None
            try:
                violation_dets = [
                    d for d in detections
                    if d.class_name in violations
                    and (d.track_id or 0) == track_id
                ]
                annotated = draw_detections(frame, violation_dets)
                fname = f"violation_{camera_id}_t{track_id}_{int(now * 1000)}.jpg"
                local_path = SNAPSHOT_STAGING_DIR / fname
                cv2.imwrite(
                    str(local_path),
                    annotated,
                    [cv2.IMWRITE_JPEG_QUALITY, SNAPSHOT_QUALITY],
                )
                image_filename = self._upload_snapshot(local_path, fname)
                local_path.unlink(missing_ok=True)
            except Exception as e:
                logger.warning(f"[emitter] Snapshot failed for {camera_id} t{track_id}: {e}")

            if INGEST_MODE == "legacy":
                # Fallback to the old batched contract
                conf = max(confidence_scores.values())
                self._post_violation(
                    camera_id=camera_id,
                    missing_apd=violations,
                    confidence=conf,
                    snapshot_path=f"/snapshots/{image_filename}" if image_filename else None,
                    fps_measured=fps_measured,
                )
            else:
                # New per-event EdgePayloadSchema contract
                self._post_edge_payload(
                    camera_id=camera_id,
                    track_id=track_id,
                    violations=violations,
                    confidence_scores=confidence_scores,
                    roi_active=roi_active,
                    image_filename=image_filename or "",
                    fps_measured=fps_measured,
                )

    def _upload_snapshot(self, local_path: Path, filename: str) -> Optional[str]:
        """Upload snapshot file to server. Returns the bare filename or None on failure."""
        url = f"{SERVER_URL}/snapshots/upload"
        try:
            with open(local_path, "rb") as f:
                resp = self._session.put(
                    url,
                    data=f,
                    headers={"Content-Type": "image/jpeg", "X-Filename": filename},
                )
            if resp.ok:
                return filename
            logger.warning(f"[emitter] Snapshot upload failed: {resp.status_code}")
        except Exception as e:
            logger.warning(f"[emitter] Snapshot upload error: {e}")
        return None

    def _post_edge_payload(
        self,
        camera_id: str,
        track_id: int,
        violations: list[str],
        confidence_scores: dict[str, float],
        roi_active: bool,
        image_filename: str,
        fps_measured: float,
    ) -> None:
        """POST a single EdgePayloadSchema event to /violations/edge-ingest."""
        url = f"{SERVER_URL}/violations/edge-ingest"
        payload = {
            "camera_id": camera_id,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "track_id": track_id,
            "violations": violations,
            "confidence_scores": confidence_scores,
            "roi_active": roi_active,
            "image_filename": image_filename,
        }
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
                    f"[emitter] {camera_id} t{track_id} → edge payload: "
                    f"{violations} conf={confidence_scores} roi={roi_active}"
                )
            else:
                logger.warning(
                    f"[emitter] Edge ingest HTTP {resp.status_code}: {resp.text[:200]}"
                )
        except Exception as e:
            logger.warning(f"[emitter] Edge ingest request failed: {e}")

    def _post_violation(
        self,
        camera_id: str,
        missing_apd: list[str],
        confidence: float,
        snapshot_path: Optional[str],
        fps_measured: float,
    ) -> None:
        """Legacy batched contract — kept for INGEST_MODE='legacy'."""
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
