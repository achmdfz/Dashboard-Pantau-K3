"""
Analytics endpoints.
GET /analytics/violations-by-class  ?location=
GET /analytics/cameras-recap
"""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app import legacy_client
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
    Counts violations by class_name, optionally filtered by camera area location.
    Returns all 5 violation classes, even if count is 0.
    """
    try:
        rows = await legacy_client.fetch_violations(limit=500)
        if location and location not in ("Semua", ""):
            rows = [r for r in rows if r["location"] == location]
        counts = {cls: 0 for cls in VIOLATION_CLASSES}
        for r in rows:
            for cls in r["missing_apd"]:
                if cls in counts:
                    counts[cls] += 1
        return [ViolationByClass(class_name=cls, count=counts[cls]) for cls in VIOLATION_CLASSES]
    except legacy_client.LegacyUnavailable:
        pass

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
    try:
        cams = await legacy_client.fetch_cameras()
        violations = await legacy_client.fetch_violations(limit=500)
        status_map = await legacy_client.fetch_camera_status_map(violations)
        totals: dict[str, int] = {}
        for v in violations:
            totals[v["camera_id"]] = totals.get(v["camera_id"], 0) + 1
        recap = [
            CameraRecap(
                camera_id=c["id"],
                name=c["name"],
                location=c["location"],
                status=status_map.get(c["id"], "online"),
                total_violations=totals.get(c["id"], 0),
            )
            for c in cams
        ]
        recap.sort(key=lambda r: r.total_violations, reverse=True)
        return recap
    except legacy_client.LegacyUnavailable:
        pass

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
