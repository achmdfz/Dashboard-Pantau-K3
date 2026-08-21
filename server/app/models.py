"""
SQLAlchemy ORM models — exact schema from HANDOFF_TO_ANTIGRAVITY.md §6
"""

import datetime
from typing import Any, Optional

from sqlalchemy import (
    BigInteger, Boolean, DateTime, Float, ForeignKey,
    Index, Integer, String, Text, func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


# ── Cameras ───────────────────────────────────────────────────────────────────

class Camera(Base):
    __tablename__ = "cameras"

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    location: Mapped[str] = mapped_column(String(64), nullable=False)
    rtsp: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="offline")
    fps: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    latency_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # JSONB stores the list of required violation classes e.g. ["no helmet", "no gloves"]
    required_classes: Mapped[Any] = mapped_column(
        JSONB,
        nullable=False,
        default=lambda: ["no helmet", "no glasses", "no boots", "no gloves", "no wearpack"],
    )

    # ROI (region of interest) polygon — list of [x, y] pixel coords in the
    # camera's native resolution (frame_width x frame_height), drawn on the
    # FE against a reference snapshot. Null = not configured yet.
    roi_polygon: Mapped[Optional[Any]] = mapped_column(JSONB, nullable=True)
    roi_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    roi_frame_width: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    roi_frame_height: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Auto-captured on camera creation (best-effort grab from `rtsp`) so the
    # ROI editor has something to calibrate against before any violation has
    # ever fired. Same '/snapshots/...' path shape as Violation.snapshot_path.
    reference_snapshot: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # AI inference toggle — True = YOLO running on Jetson, False = paused (GPU idle)
    is_ai_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    # Operating schedule JSON: {enabled, start_time, end_time, days[]}
    ai_schedule: Mapped[Optional[Any]] = mapped_column(JSONB, nullable=True)

    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False,
        server_default=func.now(), onupdate=func.now()
    )

    violations: Mapped[list["Violation"]] = relationship(
        "Violation", back_populates="camera", cascade="all, delete-orphan"
    )


# ── Violations ────────────────────────────────────────────────────────────────

class Violation(Base):
    __tablename__ = "violations"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    camera_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("cameras.id", ondelete="CASCADE"), nullable=False
    )
    timestamp: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    # JSONB list e.g. ["no helmet", "no gloves"]
    missing_apd: Mapped[Any] = mapped_column(JSONB, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    snapshot_path: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    camera: Mapped["Camera"] = relationship("Camera", back_populates="violations")

    __table_args__ = (
        Index("idx_violations_timestamp", "timestamp"),
        Index("idx_violations_camera", "camera_id", "timestamp"),
    )


# ── Users ─────────────────────────────────────────────────────────────────────

class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    # bcrypt hash — NEVER store plain text
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    # 'admin' | 'manager' | 'operator'
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    # Single character for avatar display
    avatar: Mapped[Optional[str]] = mapped_column(String(2), nullable=True)
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    audit_logs: Mapped[list["AuditLog"]] = relationship("AuditLog", back_populates="user")


# ── Audit Log ─────────────────────────────────────────────────────────────────

class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id"), nullable=True
    )
    # e.g. 'camera.add' | 'camera.delete' | 'rules.update' | 'login'
    action: Mapped[str] = mapped_column(String(64), nullable=False)
    target: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    details: Mapped[Optional[Any]] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[datetime.datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped[Optional["User"]] = relationship("User", back_populates="audit_logs")
