"""
Pydantic schemas for request validation and response serialisation.
Field names match the FE API contract exactly — do not rename.
"""

import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, field_validator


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
    confidence: float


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
