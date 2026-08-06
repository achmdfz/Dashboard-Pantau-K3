# PANTAU APD — Monitoring System
# PT PLN Indonesia Power UBP Semarang
# Real-time PPE (APD) compliance monitoring

## Project structure

```
/
├── src/                     # React frontend (LOCKED — do not edit)
├── server/                  # FastAPI backend
│   ├── app/
│   │   ├── main.py          # FastAPI app entrypoint
│   │   ├── db.py            # SQLAlchemy async engine
│   │   ├── models.py        # ORM models
│   │   ├── schemas.py       # Pydantic request/response schemas
│   │   ├── auth.py          # JWT + bcrypt + role dependencies
│   │   └── routers/
│   │       ├── auth.py      # POST /auth/login
│   │       ├── cameras.py   # GET/POST/PATCH/DELETE /cameras
│   │       ├── violations.py# GET /violations, GET /violations/recent, POST /violations/ingest
│   │       ├── analytics.py # GET /analytics/violations-by-class, GET /analytics/cameras-recap
│   │       ├── health.py    # GET /health (public)
│   │       └── snapshots.py # GET /snapshots/:filename (authed)
│   ├── alembic/             # DB migrations
│   ├── tests/               # pytest smoke tests
│   ├── seed.py              # First-run user seeding
│   ├── requirements.txt     # Pinned Python deps
│   ├── Dockerfile           # Multi-stage, non-root runtime
│   ├── docker-compose.yml   # Server + Postgres
│   └── .env.example         # Environment template
│
├── inference/               # Jetson Orin Nano inference pipeline
│   ├── main.py              # Entry point
│   ├── detector.py          # TensorRT YOLOv8n wrapper
│   ├── pipeline.py          # GStreamer multi-RTSP manager
│   ├── emitter.py           # Batched violation emitter
│   ├── watchdog.py          # Stream health + server status sync
│   ├── config.py            # All tuneable parameters
│   └── README.md            # Jetson setup guide
│
├── nginx/nginx.conf         # Reverse proxy + TLS termination
├── cron/purge_snapshots.sh  # 30-day snapshot retention
├── systemd/                 # Service unit files
├── docs/DEPLOYMENT.md       # Full deployment guide
└── HANDOFF_TO_ANTIGRAVITY.md
```

## Quick start (development)

```bash
# Backend
cd server
pip install -r requirements.txt
export DATABASE_URL="postgresql+asyncpg://pln_apd:secret@localhost:5432/pln_apd_db"
export JWT_SECRET_KEY="dev-secret-do-not-use-in-prod"
export JETSON_SERVICE_KEY="dev-service-key"
uvicorn app.main:app --reload

# Frontend
npm install
npm run dev
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for full production deployment.

## API base

`http://192.168.2.115:8000` — PLN LAN only.

## Key design decisions

- **No internet exposure** — entire stack runs on isolated `192.168.2.0/24` LAN
- **TensorRT FP16** — mandatory for ≥4 FPS on Jetson Orin Nano
- **English YOLO labels** in DB — Indonesian translation is FE-only (see `src/constants/masterClasses.js`)
- **Batched writes** — Jetson emits per 1-2s window, not per-frame
- **Auhtored snapshots** — served via authed `/snapshots/:filename`, not public static files
