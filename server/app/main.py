"""
PANTAU APD — FastAPI Main Application
PT PLN Indonesia Power UBP Semarang
"""

import os
import time
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv

# Load .env from the server/ directory into the OS env at startup so the
# `uvicorn main:app --host 0.0.0.0 --port 8000` boot command works without
# requiring ops to export env vars by hand. Production deployments should
# still inject env vars through the process manager / container spec.
load_dotenv(Path(__file__).resolve().parent.parent / ".env")

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.db import init_db
from app.routers import cameras, violations, analytics, health, auth, snapshots

# ── App Start Time (for uptime calculation) ──────────────────────────────────
_START_TIME = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: initialise DB tables (Alembic handles migrations in production).

    If the DB is unreachable (e.g. local smoke test without Postgres running),
    we log and continue — /health will report demo_mode so the operator knows.
    """
    import logging
    logging.basicConfig(level=logging.INFO)
    try:
        await init_db()
    except Exception as exc:
        logging.warning(f"[lifespan] init_db() failed: {exc} — starting in demo mode")
    yield
    # Shutdown: nothing to clean up


app = FastAPI(
    title="PANTAU APD API",
    description="Real-time PPE compliance monitoring — PT PLN Indonesia Power UBP Semarang",
    version="1.0.0",
    lifespan=lifespan,
    # Disable redoc to keep surface area small
    redoc_url=None,
)

# ── CORS ─────────────────────────────────────────────────────────────────────
# LAN-only; adjust if your dev machine is on a different subnet.
# In production, lock to 192.168.2.0/24 origins only.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],           # tighten to specific LAN IPs before production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Expose start time to health router ───────────────────────────────────────
app.state.start_time = _START_TIME

# ── Routers ──────────────────────────────────────────────────────────────────
app.include_router(auth.router)
app.include_router(health.router)
app.include_router(cameras.router)
app.include_router(violations.router)
app.include_router(analytics.router)
app.include_router(snapshots.router)
