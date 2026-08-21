"""
HTTP client + translation layer for the friend's live legacy backend
("API Monitoring K3 APD", confirmed running at LEGACY_API_URL).

That system is a separate FastAPI app with its own Indonesian schema
(jenis_pelanggaran, apd_wajib, lokasi_area — see its own /openapi.json) and
has real cameras posting real violations right now. It does NOT implement
the FE's English contract (HANDOFF_TO_ANTIGRAVITY.md §4) — this module is
the single place that normalizes its output to that contract, so routers
can stay simple.

Vocabulary below was built from live sample data on 2026-08-06, not guessed:
  GET /api/v1/kamera             → id_kamera, nama_kamera, lokasi_area, apd_wajib
  GET /api/v1/pelanggaran/terbaru → id_pelanggaran, id_kamera, nama_kamera,
                                     lokasi_area, jenis_pelanggaran,
                                     waktu_kejadian ("YYYY-MM-DD HH:MM:SS", WIB/UTC+7
                                     naive — confirmed by comparing against the
                                     server's own HTTP Date header), foto_bukti, url_foto
"""

import os
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

LEGACY_API_URL: str = os.environ.get("LEGACY_API_URL", "http://192.168.2.161:8000")
_TIMEOUT_SEC = 3.0
_WIB_OFFSET = timedelta(hours=7)

# ── Violation label translation ─────────────────────────────────────────────
# jenis_pelanggaran (Indonesian, case-insensitive) → canonical English YOLO
# label. Some rows already use the raw English label directly (early manual
# test inserts, track_id 999) — those pass through unchanged.
_JENIS_TO_EN: dict[str, str] = {
    "tidak memakai helm": "no helmet",
    "tidak memakai kacamata safety": "no glasses",
    "tidak memakai sepatu safety": "no boots",
    "tidak memakai sarung tangan safety": "no gloves",
    "tidak memakai wearpack": "no wearpack",
}
_EN_LABELS = {"no helmet", "no glasses", "no boots", "no gloves", "no wearpack"}


def normalize_violation_label(raw: str) -> str:
    key = (raw or "").strip().lower()
    if key in _EN_LABELS:
        return key
    return _JENIS_TO_EN.get(key, raw)


# ── Required-classes translation ────────────────────────────────────────────
# apd_wajib is a comma-separated string of DB keys, e.g.
# "helm,safetyglass,wearpack,seaftyboots". "seaftyboots" is the literal key
# their system uses for every camera — not a typo to "fix", just their name
# for the boots class.
_APD_KEY_TO_EN: dict[str, str] = {
    "helm": "no helmet",
    "safetyglass": "no glasses",
    "seaftyboots": "no boots",
    "safetygloves": "no gloves",
    "wearpack": "no wearpack",
}


def normalize_required_classes(apd_wajib: str) -> list[str]:
    keys = [k.strip() for k in (apd_wajib or "").split(",") if k.strip()]
    return [_APD_KEY_TO_EN.get(k.lower(), k) for k in keys]


# ── Location translation ────────────────────────────────────────────────────
# Confirmed 1:1 against the FE's 5 master locations (masterClasses.js) for
# four of them. "Gudang", "Workshop" and the two gate cameras don't
# correspond to any of the 5 — HANDOFF_TO_ANTIGRAVITY.md §4.4 explicitly
# allows adding locations beyond the original 5, so they're kept as their
# own categories rather than force-mapped into the wrong bucket.
_LOCATION_MAP: dict[str, str] = {
    "area boiler": "Boiler",
    "coal yard": "Coal Handling",
    "gardu induk": "Switchyard",
    "ruang turbin": "Turbin",
    "gudang": "Gudang",
    "workshop": "Workshop",
    "main gate / pintu masuk area kerja": "Gerbang Masuk",
    "main gate / pintu keluar area kerja": "Gerbang Keluar",
}


def normalize_location(lokasi_area: str) -> str:
    return _LOCATION_MAP.get((lokasi_area or "").strip().lower(), lokasi_area)


def _parse_legacy_timestamp(raw: str) -> datetime:
    """Legacy system stores naive local (WIB / UTC+7) timestamps."""
    naive = datetime.strptime(raw, "%Y-%m-%d %H:%M:%S")
    return (naive - _WIB_OFFSET).replace(tzinfo=timezone.utc)


class LegacyUnavailable(Exception):
    """Raised when the legacy backend can't be reached — callers should
    fall back to the local DB rather than surface this to the FE."""


async def fetch_cameras() -> list[dict]:
    async with httpx.AsyncClient(base_url=LEGACY_API_URL, timeout=_TIMEOUT_SEC) as client:
        try:
            resp = await client.get("/api/v1/kamera")
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise LegacyUnavailable(str(exc)) from exc
        rows = resp.json()

    return [
        {
            "id": r["id_kamera"],
            "name": r["nama_kamera"],
            "location": normalize_location(r["lokasi_area"]),
            "rtsp": None,
            "fps": None,
            "latency_ms": None,
            "required_classes": normalize_required_classes(r["apd_wajib"]),
        }
        for r in rows
    ]


async def fetch_violations(limit: int = 200) -> list[dict]:
    """Each row from /pelanggaran/terbaru is one detected violation event —
    the legacy API has no track_id to group multiple simultaneous violations
    of the same person, so each becomes its own event with a single-item
    missing_apd list (matches the real granularity, doesn't fabricate grouping)."""
    async with httpx.AsyncClient(base_url=LEGACY_API_URL, timeout=_TIMEOUT_SEC) as client:
        try:
            resp = await client.get("/api/v1/pelanggaran/terbaru", params={"limit": limit})
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise LegacyUnavailable(str(exc)) from exc
        rows = resp.json()

    out = []
    for r in rows:
        raw_confidence = next(
            (r.get(key) for key in ("confidence", "confidence_score", "skor_confidence", "akurasi")
             if r.get(key) is not None),
            None,
        )
        confidence = None
        if raw_confidence is not None:
            try:
                confidence = float(raw_confidence)
                if 1 < confidence <= 100:
                    confidence /= 100
                if not 0 <= confidence <= 1:
                    confidence = None
            except (TypeError, ValueError):
                confidence = None
        out.append({
            "id": r["id_pelanggaran"],
            "camera_id": r["id_kamera"],
            "camera_name": r["nama_kamera"],
            "location": normalize_location(r["lokasi_area"]),
            "timestamp": _parse_legacy_timestamp(r["waktu_kejadian"]),
            "missing_apd": [normalize_violation_label(r["jenis_pelanggaran"])],
            # Absolute URL to the legacy server's own /static/ dir — works
            # fine as a plain <img src>, but the FE's authenticated
            # fetchSnapshotBlob() (which assumes a relative /snapshots/ path
            # on our own server) won't resolve it. Known gap, not fixed here.
            "snapshot_path": r.get("url_foto"),
            "confidence": confidence,
        })
    return out


async def fetch_camera_status_map(violations: Optional[list[dict]] = None) -> dict[str, str]:
    """'violation' if the camera's most recent event was <10s ago, else 'online'.
    Same semantics as the original local-DB _camera_status — 'offline' can't
    be detected without a heartbeat, matching the caveat already documented
    on the local implementation."""
    if violations is None:
        violations = await fetch_violations()
    now = datetime.now(timezone.utc)
    latest: dict[str, datetime] = {}
    for v in violations:
        cid = v["camera_id"]
        if cid not in latest or v["timestamp"] > latest[cid]:
            latest[cid] = v["timestamp"]
    return {
        cid: ("violation" if (now - ts).total_seconds() < 10 else "online")
        for cid, ts in latest.items()
    }
