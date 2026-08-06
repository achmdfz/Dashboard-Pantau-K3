"""
Inference pipeline configuration.
Reads from environment variables or a .env file.
"""

import os
from pathlib import Path

# ── Server connection ─────────────────────────────────────────────────────────
# Jetson edge device IP (sent by friend 2026-08-06)
SERVER_URL: str = os.environ.get("SERVER_URL", "http://192.168.2.161:8000")
JETSON_SERVICE_KEY: str = os.environ.get("JETSON_SERVICE_KEY", "change-me")

# Which ingest contract the Jetson POSTs. The friend's EdgePayloadSchema
# (per-event, with track_id / confidence_scores / roi_active) is the newer
# shape and is the default. Set to "legacy" to fall back to the old
# /violations/ingest batched contract.
INGEST_MODE: str = os.environ.get("INGEST_MODE", "edge")

# ── Model ─────────────────────────────────────────────────────────────────────
MODEL_PATH: Path = Path(os.environ.get("MODEL_PATH", "/opt/pantau-apd/models/yolov8n_apd.engine"))
INPUT_SIZE: int = 640          # MUST stay 640 — 1280 is 4x slower and breaks real-time
CONFIDENCE_THRESHOLD: float = float(os.environ.get("CONF_THRESHOLD", "0.45"))
IOU_THRESHOLD: float = float(os.environ.get("IOU_THRESHOLD", "0.45"))

# ── Inference ─────────────────────────────────────────────────────────────────
INFERENCE_FPS: int = int(os.environ.get("INFERENCE_FPS", "4"))    # frames to infer per second
BATCH_WINDOW_SEC: float = float(os.environ.get("BATCH_WINDOW_SEC", "1.5"))
MIN_VIOLATION_FRAMES: int = int(os.environ.get("MIN_VIOLATION_FRAMES", "3"))

# ── Snapshot ──────────────────────────────────────────────────────────────────
SNAPSHOT_STAGING_DIR: Path = Path(os.environ.get("SNAPSHOT_STAGING_DIR", "/tmp/pantau_snapshots"))
SNAPSHOT_QUALITY: int = 85   # JPEG quality (0–100)

# ── Stream health ─────────────────────────────────────────────────────────────
OFFLINE_THRESHOLD_SEC: int = 10   # mark camera offline after this many seconds with no frames
RECONNECT_INTERVAL_SEC: int = 15  # retry interval for failed streams

# ── YOLO class mapping ────────────────────────────────────────────────────────
# Maps integer class IDs from the YOLO model to the English label strings
# stored in the DB. MUST match the labels used during training.
# Adjust indices if your model was trained in a different order.
CLASS_MAP: dict[int, str] = {
    0: "person",
    1: "helmet",
    2: "glasses",
    3: "boots",
    4: "gloves",
    5: "wearpack",
    6: "no helmet",
    7: "no glasses",
    8: "no boots",
    9: "no gloves",
    10: "no wearpack",
}

VIOLATION_CLASSES: set[str] = {
    "no helmet", "no glasses", "no boots", "no gloves", "no wearpack"
}
