"""
PANTAU APD — Jetson Inference Entry Point

Startup sequence:
  1. Load camera list from FastAPI server (GET /cameras)
  2. Load TensorRT engine
  3. Start one GStreamer pipeline thread per camera
  4. Start stream watchdog
  5. Run inference loop: pull frames → infer → push to emitter
"""

import logging
import signal
import sys
import time
from typing import Optional

import requests

from config import (
    INFERENCE_FPS,
    JETSON_SERVICE_KEY,
    MODEL_PATH,
    SERVER_URL,
)
from detector import TRTDetector
from emitter import ViolationEmitter
from pipeline import PipelineManager
from watchdog import StreamWatchdog

# ── ROI toggling ──────────────────────────────────────────────────────────────
# If your deployment has a defined Region of Interest (line/polygon on the
# stream), set this False outside the ROI so the Jetson can suppress
# violation emits. Until a real ROI module is wired, default to "active".
ROI_ACTIVE_DEFAULT: bool = True

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s — %(message)s",
    datefmt="%H:%M:%S",
)
logger = logging.getLogger("main")

_RUNNING = True


def handle_signal(sig, frame):
    global _RUNNING
    logger.info(f"Signal {sig} received — shutting down.")
    _RUNNING = False


def fetch_cameras() -> list[dict]:
    """Fetch camera list from server. Retries until successful."""
    url = f"{SERVER_URL}/cameras"
    headers = {"X-Service-Key": JETSON_SERVICE_KEY}
    while True:
        try:
            resp = requests.get(url, headers=headers, timeout=10)
            if resp.ok:
                cameras = resp.json()
                logger.info(f"[main] Fetched {len(cameras)} cameras from server.")
                return cameras
            logger.warning(f"[main] GET /cameras returned {resp.status_code} — retrying in 5s")
        except Exception as e:
            logger.warning(f"[main] Cannot reach server: {e} — retrying in 5s")
        time.sleep(5)


def run_inference_loop(
    pipeline: PipelineManager,
    detector: TRTDetector,
    emitter: ViolationEmitter,
    camera_ids: list[str],
) -> None:
    """
    Main inference loop. Pulls frames from each camera in round-robin,
    runs detection, reports FPS, and pushes to emitter.
    """
    frame_interval = 1.0 / max(INFERENCE_FPS, 1)
    fps_counters: dict[str, list[float]] = {cid: [] for cid in camera_ids}

    while _RUNNING:
        loop_start = time.time()

        for camera_id in camera_ids:
            frame = pipeline.get_frame(camera_id)
            if frame is None:
                continue

            t0 = time.time()
            detections = detector.infer(frame)
            infer_ms = (time.time() - t0) * 1000

            # FPS calculation — rolling 10-frame window
            now = time.time()
            fps_counters[camera_id].append(now)
            if len(fps_counters[camera_id]) > 10:
                fps_counters[camera_id].pop(0)
            fps = (
                len(fps_counters[camera_id]) /
                max(now - fps_counters[camera_id][0], 0.001)
                if len(fps_counters[camera_id]) > 1 else 0.0
            )

            logger.debug(
                f"[{camera_id}] {len(detections)} detections | "
                f"{infer_ms:.1f}ms | {fps:.1f} FPS"
            )
            print(
                f"[{camera_id}] FPS={fps:.1f} | dets={len(detections)} | "
                f"infer={infer_ms:.0f}ms",
                flush=True,
            )

            emitter.push(
                camera_id,
                frame,
                detections,
                fps,
                roi_active=ROI_ACTIVE_DEFAULT,
            )

        # Throttle to INFERENCE_FPS
        elapsed = time.time() - loop_start
        sleep_time = frame_interval - elapsed
        if sleep_time > 0:
            time.sleep(sleep_time)


def main() -> None:
    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    logger.info("=" * 60)
    logger.info("PANTAU APD — Jetson Inference Pipeline")
    logger.info(f"Server: {SERVER_URL}")
    logger.info(f"Model:  {MODEL_PATH}")
    logger.info(f"Target: {INFERENCE_FPS} FPS per stream")
    logger.info("=" * 60)

    # 1. Fetch cameras
    cameras = fetch_cameras()
    online_cameras = [c for c in cameras if c.get("rtsp")]
    if not online_cameras:
        logger.error("No cameras with RTSP URLs found. Exiting.")
        sys.exit(1)

    # 2. Load TensorRT engine
    detector = TRTDetector(MODEL_PATH)

    # 3. Start GStreamer pipelines
    pipeline = PipelineManager()
    for cam in online_cameras:
        pipeline.add_camera(cam["id"], cam["rtsp"])

    # 4. Start watchdog
    watchdog = StreamWatchdog(pipeline)
    watchdog.start()

    # 5. Create emitter
    emitter = ViolationEmitter()

    # 6. Run inference loop (blocks until shutdown signal)
    camera_ids = [c["id"] for c in online_cameras]
    logger.info(f"[main] Running inference on: {camera_ids}")
    try:
        run_inference_loop(pipeline, detector, emitter, camera_ids)
    finally:
        watchdog.stop()
        pipeline.stop_all()
        logger.info("[main] Shutdown complete.")


if __name__ == "__main__":
    main()
