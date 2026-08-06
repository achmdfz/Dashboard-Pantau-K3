"""
Stream watchdog — monitors camera RTSP health and updates server status.

Runs in a dedicated thread. Every OFFLINE_THRESHOLD_SEC seconds:
  1. Checks which cameras the pipeline manager reports as offline.
  2. PATCHes their status on the server.
  3. If a previously offline camera comes back online, PATCHes status → "online".
"""

import logging
import threading
import time
from typing import Optional

import requests

from config import (
    JETSON_SERVICE_KEY,
    OFFLINE_THRESHOLD_SEC,
    SERVER_URL,
)

logger = logging.getLogger(__name__)

_CHECK_INTERVAL = max(5, OFFLINE_THRESHOLD_SEC // 2)


class StreamWatchdog:
    """
    Monitors pipeline.CameraStream objects and syncs camera status to the server.

    Usage:
        watchdog = StreamWatchdog(pipeline_manager)
        watchdog.start()
        # ...
        watchdog.stop()
    """

    def __init__(self, pipeline_manager) -> None:
        self._mgr = pipeline_manager
        self._running = False
        self._thread: Optional[threading.Thread] = None
        self._known_statuses: dict[str, str] = {}  # camera_id → last pushed status

        self._session = requests.Session()
        self._session.headers.update({
            "X-Service-Key": JETSON_SERVICE_KEY,
            "Content-Type": "application/json",
        })

    def start(self) -> None:
        self._running = True
        self._thread = threading.Thread(
            target=self._run, daemon=True, name="stream-watchdog"
        )
        self._thread.start()
        logger.info("[watchdog] Started.")

    def stop(self) -> None:
        self._running = False

    def _run(self) -> None:
        while self._running:
            try:
                self._check_all()
            except Exception as e:
                logger.error(f"[watchdog] Error during check: {e}")
            time.sleep(_CHECK_INTERVAL)

    def _check_all(self) -> None:
        streams = self._mgr._streams  # direct access — same process
        for camera_id, stream in streams.items():
            new_status = "offline" if stream.is_offline else None
            # If not offline and we previously flagged it as offline, mark online
            if not stream.is_offline and self._known_statuses.get(camera_id) == "offline":
                new_status = "online"

            if new_status and self._known_statuses.get(camera_id) != new_status:
                self._patch_camera_status(camera_id, new_status)
                self._known_statuses[camera_id] = new_status

    def _patch_camera_status(self, camera_id: str, status: str) -> None:
        url = f"{SERVER_URL}/cameras/{camera_id}"
        try:
            resp = self._session.patch(url, json={"status": status}, timeout=5)
            if resp.ok:
                logger.info(f"[watchdog] {camera_id} → status={status}")
            else:
                logger.warning(f"[watchdog] PATCH {camera_id} failed: {resp.status_code}")
        except Exception as e:
            logger.warning(f"[watchdog] PATCH {camera_id} error: {e}")
