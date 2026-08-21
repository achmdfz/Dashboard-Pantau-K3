"""
Pydantic schemas for request validation and response serialisation.
Field names match the FE API contract exactly — do not rename.
"""

import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, field_validator, model_validator


# ─────────────────────────────────────────────────────────────────────────────
# Camera schemas
# ─────────────────────────────────────────────────────────────────────────────

class CameraBase(BaseModel):
    name: str
    location: str
    rtsp: Optional[str] = None
    required_classes: list[str] = [
        "no helmet", "no glasses", "no boots", "no gloves", "no wearpack"
    ]


class CameraCreate(CameraBase):
    id: str  # e.g. "CAM-001"


class CameraUpdate(BaseModel):
    """All fields optional for PATCH semantics."""
    name: Optional[str] = None
    location: Optional[str] = None
    rtsp: Optional[str] = None
    status: Optional[str] = None
    fps: Optional[int] = None
    latency_ms: Optional[int] = None


class CameraRulesUpdate(BaseModel):
    required_classes: list[str]


class CameraRoiUpdate(BaseModel):
    roi_polygon: list[list[float]]  # [[x1,y1],[x2,y2],...] — >=3 points when active, native pixel coords
    roi_active: bool
    frame_width: int
    frame_height: int

    @model_validator(mode="after")
    def _validate_polygon(self) -> "CameraRoiUpdate":
        # Only enforce minimum 3-point rule when ROI is being activated.
        # Allows saving an empty/cleared polygon when roi_active=False.
        if self.roi_active and len(self.roi_polygon) < 3:
            raise ValueError("roi_polygon needs at least 3 points to form an area when roi_active=True.")
        return self


class ToggleAIPayload(BaseModel):
    is_active: bool


class SchedulePayload(BaseModel):
    enabled: bool
    start_time: str   # "HH:MM"
    end_time: str     # "HH:MM"
    days: list[str]   # ["mon", "tue", ...]


class CameraOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    location: str
    rtsp: Optional[str]
    status: str
    fps: int
    latency_ms: Optional[int]
    required_classes: list[str]
    roi_polygon: Optional[list[list[float]]] = None
    roi_active: bool = False
    roi_frame_width: Optional[int] = None
    roi_frame_height: Optional[int] = None
    reference_snapshot: Optional[str] = None
    is_ai_active: bool = True
    ai_schedule: Optional[dict] = None


# ─────────────────────────────────────────────────────────────────────────────
# Violation schemas
# ─────────────────────────────────────────────────────────────────────────────

class ViolationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    camera_id: str
    camera_name: str = ""   # populated by join in router
    location: str = ""      # populated by join in router
    timestamp: datetime.datetime
    missing_apd: list[str]
    snapshot_path: Optional[str]
    confidence: Optional[float]


class ViolationListOut(BaseModel):
    items: list[ViolationOut]
    total: int


class ViolationIngest(BaseModel):
    """
    Single detection record POSTed by the Jetson emitter.
    One ingest request may carry a batch; wrap in list.
    """
    camera_id: str
    timestamp: datetime.datetime
    missing_apd: list[str]
    confidence: float
    snapshot_path: Optional[str] = None


class ViolationBatchIngest(BaseModel):
    events: list[ViolationIngest]


# ─────────────────────────────────────────────────────────────────────────────
# Edge payload schema (per-event contract from Jetson inference)
# Field names and types match the Pydantic model defined on the Jetson side:
#   camera_id: str
#   timestamp: datetime
#   track_id: int          — ByteTrack / DeepSORT person ID
#   violations: List[str]  — YOLO English labels, e.g. ["no helmet"]
#   confidence_scores: Dict[str, float]  — per-class confidence
#   roi_active: bool       — true if the person is inside the configured ROI
#   image_filename: str    — filename of the snapshot uploaded via PUT /snapshots/upload
# ─────────────────────────────────────────────────────────────────────────────


class EdgePayloadSchema(BaseModel):
    """Per-event payload sent by the Jetson edge device.

    One HTTP request == one tracked person one violation frame.
    The server translates this into the legacy Violation row shape
    (missing_apd, confidence, snapshot_path) so the FE contract stays stable.
    """

    camera_id: str
    timestamp: datetime.datetime
    track_id: int
    violations: list[str]
    confidence_scores: dict[str, float]
    roi_active: bool
    image_filename: str


class EdgePayloadBatch(BaseModel):
    """Optional wrapper if the Jetson ever wants to batch multiple events
    in a single HTTP request. Currently the emitter posts single events.
    """

    events: list[EdgePayloadSchema]


# ─────────────────────────────────────────────────────────────────────────────
# Analytics schemas
# ─────────────────────────────────────────────────────────────────────────────

class ViolationByClass(BaseModel):
    class_name: str
    count: int


class CameraRecap(BaseModel):
    camera_id: str
    name: str
    location: str
    status: str
    total_violations: int


# ─────────────────────────────────────────────────────────────────────────────
# Health schema
# ─────────────────────────────────────────────────────────────────────────────

class HealthOut(BaseModel):
    status: str               # "healthy" | "demo_mode" | "error"
    jetson_latency_ms: Optional[int]
    cameras_online: int
    cameras_total: int
    uptime_seconds: int


# ─────────────────────────────────────────────────────────────────────────────
# Auth schemas
# ─────────────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    username: str
    name: str
    role: str


class LoginResponse(BaseModel):
    access_token: str
    expires_in: int           # seconds (28800 = 8h)
    user: UserOut
