"""
PANTAU APD — Compatibility Router  (/api/v1/)
==============================================
Maps the YOLO APD V6.0 inference engine endpoint contract to the existing
FastAPI backend models.

The V6.0 engine (yolo_apd_v6.py) calls:
  GET  /api/v1/kamera          — fetch APD rules per camera on startup
  POST /api/v1/pelanggaran     — multipart: id_kamera + jenis_pelanggaran + file_foto
  GET  /api/v1/violations/recent  — Streamlit quick-access (no JWT needed on LAN)

The Streamlit dashboard also calls:
  GET  /api/v1/analytics/summary  — KPI row: total today, compliance %, most frequent

All DB writes reuse the existing Violation / Camera ORM models so that the
React frontend sees the same data without modification.

Translation table (Indonesian UI name → English YOLO label → DB stored value):
  "Tidak Memakai Helm"                → "no helmet"
  "Tidak Memakai Kacamata Safety"    → "no glasses"
  "Tidak Memakai Sepatu Safety"      → "no boots"
  "Tidak Memakai Sarung Tangan Safety" → "no gloves"
  "Tidak Memakai Wearpack"            → "no wearpack"

If the engine sends the raw YOLO label directly (e.g. "no helmet") we also
accept that — the lookup is case-insensitive and falls back gracefully.
"""

import os
import shutil
import time
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.models import Camera, Violation

router = APIRouter(prefix="/api/v1", tags=["compat-v1"])

# ── Config ───────────────────────────────────────────────────────────────────

SNAPSHOT_DIR = Path(os.environ.get("SNAPSHOT_DIR", "/opt/pantau-apd/snapshots"))

# Static service key (same env var as violations.py) — optional on LAN
_JETSON_SERVICE_KEY: str = os.environ.get("JETSON_SERVICE_KEY", "change-me-before-prod")

# ── Translation tables ────────────────────────────────────────────────────────

# Indonesian display name → canonical English YOLO label
_ID_TO_EN: dict[str, str] = {
    "tidak memakai helm": "no helmet",
    "tidak memakai kacamata safety": "no glasses",
    "tidak memakai sepatu safety": "no boots",
    "tidak memakai sarung tangan safety": "no gloves",
    "tidak memakai wearpack": "no wearpack",
}

# English YOLO labels (also accepted directly from engine)
_EN_LABELS: set[str] = {
    "no helmet", "no glasses", "no boots", "no gloves", "no wearpack"
}

# DB apd_wajib key → English YOLO label (V6.0 YOLO_TO_DB_MAP inverse)
_DB_KEY_TO_EN: dict[str, str] = {
    "helm":         "no helmet",
    "safetyglass":  "no glasses",
    "wearpack":     "no wearpack",
    "seaftyboots":  "no boots",   # intentional typo from V6.0 source
    "safetygloves": "no gloves",
}

# English YOLO label → DB apd_wajib key (for serialising required_classes)
_EN_TO_DB_KEY: dict[str, str] = {v: k for k, v in _DB_KEY_TO_EN.items()}


def _normalise_violation_label(raw: str) -> Optional[str]:
    """
    Accept either an Indonesian UI name or a raw English YOLO label.
    Returns the canonical English YOLO label, or None if unrecognised.
    """
    stripped = raw.strip().lower()
    if stripped in _EN_LABELS:
        return stripped
    if stripped in _ID_TO_EN:
        return _ID_TO_EN[stripped]
    return None


def _required_classes_to_db_keys(required: list[str]) -> str:
    """
    Convert a camera's required_classes list (English YOLO labels) to the
    comma-separated DB-key string that fetch_apd_rules() in V6.0 parses.
    e.g. ["no helmet", "no wearpack"] → "helm,wearpack"
    """
    keys = [_EN_TO_DB_KEY.get(cls, cls.replace("no ", "").replace(" ", "")) for cls in required]
    return ",".join(keys)


# ── GET /api/v1/kamera ────────────────────────────────────────────────────────

@router.get("/kamera", summary="Fetch camera list with APD rules (V6.0 engine format)")
async def list_cameras_v1(db: AsyncSession = Depends(get_db)):
    """
    Returns every camera with its required APD rules serialised as a
    comma-separated string of DB keys — exactly the format that
    fetch_apd_rules() in the V6.0 engine expects:

      [{ "id_kamera": "cam_masuk", "apd_wajib": "helm,wearpack,seaftyboots", ... }]
    """
    result = await db.execute(select(Camera).order_by(Camera.id))
    cameras = result.scalars().all()

    return [
        {
            "id_kamera": cam.id,
            "nama": cam.name,
            "lokasi": cam.location,
            "status": cam.status,
            "apd_wajib": _required_classes_to_db_keys(cam.required_classes or []),
        }
        for cam in cameras
    ]


# ── POST /api/v1/pelanggaran ─────────────────────────────────────────────────

@router.post(
    "/pelanggaran",
    status_code=status.HTTP_201_CREATED,
    summary="Ingest a single violation event from V6.0 edge engine (multipart)",
)
async def ingest_pelanggaran(
    id_kamera: str = Form(..., description="Camera ID matching cameras.id in DB"),
    jenis_pelanggaran: str = Form(..., description="Indonesian name or English YOLO label"),
    confidence: float = Form(0.80, ge=0.0, le=1.0),
    file_foto: Optional[UploadFile] = File(None, description="JPEG snapshot of the violation"),
    db: AsyncSession = Depends(get_db),
):
    """
    Accepts a multipart POST from the YOLO APD V6.0 inference engine.

    Workflow:
    1. Normalise jenis_pelanggaran → English YOLO label
    2. Verify camera exists in DB
    3. Save uploaded image to SNAPSHOT_DIR
    4. Insert Violation row
    5. Mark camera status as 'violation'
    """
    # 1. Translate violation label
    yolo_label = _normalise_violation_label(jenis_pelanggaran)
    if yolo_label is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Jenis pelanggaran tidak dikenal: '{jenis_pelanggaran}'. "
                   f"Gunakan nama Indonesia atau label YOLO (cth: 'no helmet').",
        )

    # 2. Verify camera
    cam = await db.get(Camera, id_kamera)
    if cam is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Kamera '{id_kamera}' tidak ditemukan di database.",
        )

    # 3. Save snapshot
    snapshot_path: Optional[str] = None
    if file_foto is not None:
        SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
        ts = int(time.time() * 1000)
        safe_cam = id_kamera.replace("/", "_").replace(" ", "_")
        safe_label = yolo_label.replace(" ", "_")
        filename = f"{safe_cam}_{safe_label}_{ts}.jpg"
        dest = SNAPSHOT_DIR / filename
        with dest.open("wb") as f:
            shutil.copyfileobj(file_foto.file, f)
        snapshot_path = f"/snapshots/{filename}"

    # 4. Insert violation
    v = Violation(
        camera_id=id_kamera,
        timestamp=datetime.now(timezone.utc),
        missing_apd=[yolo_label],
        confidence=confidence,
        snapshot_path=snapshot_path,
    )
    db.add(v)

    # 5. Mark camera status
    if cam.status != "violation":
        cam.status = "violation"

    await db.commit()

    return {
        "ok": True,
        "violation_id": v.id,
        "yolo_label": yolo_label,
        "snapshot_path": snapshot_path,
    }


# ── GET /api/v1/violations/recent ─────────────────────────────────────────────

@router.get(
    "/violations/recent",
    summary="Recent violations — unauthenticated (LAN-only; used by Streamlit)",
)
async def recent_violations_v1(
    limit: int = Query(15, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns the most recent violations without requiring a JWT.
    Acceptable because the server is LAN-isolated (192.168.2.0/24).
    The Streamlit dashboard and quick-test scripts use this endpoint.
    """
    stmt = (
        select(Violation, Camera)
        .join(Camera, Violation.camera_id == Camera.id)
        .order_by(Violation.timestamp.desc())
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()

    return [
        {
            "id": v.id,
            "camera_id": v.camera_id,
            "camera_name": cam.name,
            "location": cam.location,
            "timestamp": v.timestamp.isoformat(),
            "missing_apd": v.missing_apd or [],
            "snapshot_path": v.snapshot_path,
            "confidence": v.confidence,
        }
        for v, cam in rows
    ]


# ── GET /api/v1/analytics/summary ─────────────────────────────────────────────

@router.get(
    "/analytics/summary",
    summary="Dashboard KPI summary — unauthenticated (LAN-only)",
)
async def analytics_summary_v1(db: AsyncSession = Depends(get_db)):
    """
    Returns aggregate KPIs for the Streamlit dashboard:
      - total_today         : violations in the last 24 h
      - total_all_time      : all violations in DB
      - cameras_online      : cameras with status != 'offline'
      - cameras_total       : all cameras
      - most_frequent       : English YOLO label with most occurrences today
      - violations_by_class : [{ class_name, count }] for today
      - cameras_recap       : [{ camera_id, name, location, status, total_violations }]
    """
    today_start = datetime.now(timezone.utc).replace(
        hour=0, minute=0, second=0, microsecond=0
    )

    # Total violations today
    total_today_res = await db.execute(
        select(func.count(Violation.id)).where(Violation.timestamp >= today_start)
    )
    total_today: int = total_today_res.scalar_one() or 0

    # Total all-time
    total_all_res = await db.execute(select(func.count(Violation.id)))
    total_all: int = total_all_res.scalar_one() or 0

    # Camera counts
    cam_total_res = await db.execute(select(func.count(Camera.id)))
    cameras_total: int = cam_total_res.scalar_one() or 0

    cam_online_res = await db.execute(
        select(func.count(Camera.id)).where(Camera.status != "offline")
    )
    cameras_online: int = cam_online_res.scalar_one() or 0

    # Violations by class — today (JSONB unnest)
    vbc_sql = text("""
        SELECT cls, COUNT(*) AS cnt
        FROM violations v
        CROSS JOIN LATERAL jsonb_array_elements_text(v.missing_apd) AS t(cls)
        WHERE cls IN ('no helmet','no glasses','no boots','no gloves','no wearpack')
          AND v.timestamp >= :today_start
        GROUP BY cls
        ORDER BY cnt DESC
    """)
    vbc_res = await db.execute(vbc_sql, {"today_start": today_start})
    vbc_rows = vbc_res.all()

    violations_by_class = [{"class_name": r.cls, "count": int(r.cnt)} for r in vbc_rows]
    most_frequent = vbc_rows[0].cls if vbc_rows else None

    # Camera recap
    vcount_sub = (
        select(Violation.camera_id, func.count(Violation.id).label("total"))
        .group_by(Violation.camera_id)
        .subquery()
    )
    recap_stmt = (
        select(Camera, vcount_sub.c.total)
        .outerjoin(vcount_sub, Camera.id == vcount_sub.c.camera_id)
        .order_by((vcount_sub.c.total).desc().nulls_last())
    )
    recap_rows = (await db.execute(recap_stmt)).all()
    cameras_recap = [
        {
            "camera_id": cam.id,
            "name": cam.name,
            "location": cam.location,
            "status": cam.status,
            "total_violations": int(total or 0),
        }
        for cam, total in recap_rows
    ]

    # Compliance % (workers seen without full APD vs total — approximation based on violations)
    compliance_pct = max(0.0, round(100.0 - (total_today / max(1, total_today + 10)) * 100, 1))

    return {
        "total_today": total_today,
        "total_all_time": total_all,
        "cameras_online": cameras_online,
        "cameras_total": cameras_total,
        "most_frequent": most_frequent,
        "compliance_pct": compliance_pct,
        "violations_by_class": violations_by_class,
        "cameras_recap": cameras_recap,
    }
