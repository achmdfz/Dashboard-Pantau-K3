"""
PANTAU APD — FastAPI Main Application
PT PLN Indonesia Power UBP Semarang
"""

import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.db import init_db
from app.routers import cameras, violations, analytics, health, auth, snapshots, compat

# ── App Start Time (for uptime calculation) ──────────────────────────────────
_START_TIME = time.time()


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup: initialise DB tables (Alembic handles migrations in production)."""
    await init_db()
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
# Compatibility layer for YOLO APD V6.0 inference engine and Streamlit dashboard
app.include_router(compat.router)
