"""
Analytics endpoints.
GET /analytics/violations-by-class  ?location=
GET /analytics/cameras-recap
"""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.db import get_db
from app.models import Camera, User, Violation
from app.schemas import CameraRecap, ViolationByClass

router = APIRouter(prefix="/analytics", tags=["analytics"])

# Canonical violation class order — matches FE masterClasses.js
VIOLATION_CLASSES = ["no helmet", "no glasses", "no boots", "no gloves", "no wearpack"]


# ── GET /analytics/violations-by-class ───────────────────────────────────────

@router.get("/violations-by-class", response_model=list[ViolationByClass])
async def violations_by_class(
    location: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """
    Unnests the JSONB missing_apd array and counts by class_name.
    Optionally filtered by camera area location.
    Returns all 5 violation classes, even if count is 0.
    """
    # Build raw SQL to unnest JSONB array and count
    location_filter = ""
    params: dict = {}
    if location and location not in ("Semua", ""):
        location_filter = "AND c.location = :location"
        params["location"] = location

    sql = text(f"""
        SELECT cls, COUNT(*) AS cnt
        FROM violations v
        JOIN cameras c ON c.id = v.camera_id
        CROSS JOIN LATERAL jsonb_array_elements_text(v.missing_apd) AS t(cls)
        WHERE cls IN ('no helmet','no glasses','no boots','no gloves','no wearpack')
        {location_filter}
        GROUP BY cls
    """)

    result = await db.execute(sql, params)
    rows = {row.cls: row.cnt for row in result}

    # Return all classes in canonical order, 0 if missing
    return [
        ViolationByClass(class_name=cls, count=rows.get(cls, 0))
        for cls in VIOLATION_CLASSES
    ]


# ── GET /analytics/cameras-recap ─────────────────────────────────────────────

@router.get("/cameras-recap", response_model=list[CameraRecap])
async def cameras_recap(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
):
    """
    Per-camera total violation counts, sorted descending by violations.
    """
    # Subquery: count violations per camera
    vcount = (
        select(
            Violation.camera_id,
            func.count(Violation.id).label("total"),
        )
        .group_by(Violation.camera_id)
        .subquery()
    )

    stmt = (
        select(Camera, vcount.c.total)
        .outerjoin(vcount, Camera.id == vcount.c.camera_id)
        .order_by((vcount.c.total).desc().nulls_last())
    )

    rows = (await db.execute(stmt)).all()

    return [
        CameraRecap(
            camera_id=cam.id,
            name=cam.name,
            location=cam.location,
            status=cam.status,
            total_violations=int(total or 0),
        )
        for cam, total in rows
    ]
