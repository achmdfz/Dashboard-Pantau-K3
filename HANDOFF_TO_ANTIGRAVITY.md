# PANTAU APD — Backend & ML Handoff Brief

> **Target:** Antigravity / ML engineer / backend dev
> **From:** FE engineer (CE fresh on FE, this is first build)
> **Scope:** FastAPI server + YOLOv8 inference on Jetson Orin Nano

---

## 1. Project context

Build a real-time PPE (APD) compliance monitoring system for **PT PLN Indonesia Power UBP Semarang**. The frontend is already built in React and expects a specific API contract. This document defines what the backend + ML pipeline must deliver.

**Production scale target:** ~25 cameras total across the UBP Semarang site.
**Demo target (now):** 2 cameras.

The system will scale by adding more Jetsons + cameras in proportion. Architecture must allow that.

---

## 2. Hardware inventory

| Component | Spec | Count for demo | Count for production |
|---|---|---|---|
| IP Cameras | RTSP, 25 FPS, PoE | 2 | 25 |
| Edge inference | Nvidia Jetson Orin Nano 8GB | 1 | 4–5 (5 cams each) |
| Backend server | x86 Linux, FastAPI + Postgres | 1 | 1 (or scale out) |
| Network | Gigabit LAN, VLAN-isolated | 1 | 1 |

**Networking assumption:** entire stack runs on PLN's isolated LAN at `192.168.2.0/24`. **No public internet exposure. No inbound from outside the VLAN.** This must be confirmed with PLN IT before any deployment work starts — if it's not isolated, scope of this project doubles and timeline needs renegotiation.

Server address: `http://192.168.2.115:8000` (per existing PRD).

---

## 3. Critical ML parameters (commit to these in writing)

Use these exact targets. Anything weaker than this and the system is not real-time:

| Parameter | Target | Hard floor (don't go below) |
|---|---|---|
| Model | YOLOv8n (or YOLOv8s max) | YOLOv8n is safer for Jetson |
| Input resolution | 640 × 640 | Don't use 1280 — 4× slower, not viable |
| Inference engine | **TensorRT** (NOT raw PyTorch) | PyTorch ≈ 3 FPS, TensorRT FP16 ≈ 25-30 FPS |
| Precision | FP16 or INT8 | Required for real-time |
| Per-camera FPS | ≥ 4 FPS demonstrated | Lower means missing violations |
| Multi-stream | ≥ 2 simultaneous RTSP streams | Demo requires 2; production will require 5 |
| Camera count | 2 for demo | 5 per Jetson for production scale |

**Deal-breakers to flag immediately:**
- If you propose PyTorch instead of TensorRT, that's a -8x perf hit. Stop and use TensorRT.
- If you propose >640×640 input, that's a 4x hit. Stop.
- If you can't process 2 RTSP streams simultaneously at ≥4 FPS each, the Jetson SKU is wrong.

---

## 4. Frontend API contract — **do not deviate**

The FE is already built and assumes this exact contract. Changing field names or shapes means FE rework. Field names use **English YOLO labels** (`no helmet`, not `Tanpa Helm`) — translation to Indonesian happens only in FE display layer via `CLASS_LABELS_ID`.

### 4.1 Endpoints

```
GET    /health
GET    /cameras
GET    /cameras/:id
POST   /cameras
PATCH  /cameras/:id
DELETE /cameras/:id
PUT    /cameras/:id/rules
GET    /violations
GET    /violations/recent
POST   /auth/login                  ← JWT, see §7
GET    /analytics/violations-by-class
GET    /analytics/cameras-recap
```

### 4.2 Response shapes (exact field names)

`GET /health` →
```json
{
  "status": "healthy" | "demo_mode" | "error",
  "jetson_latency_ms": 28,
  "cameras_online": 5,
  "cameras_total": 6,
  "uptime_seconds": 86400
}
```

`GET /cameras` and `GET /cameras/:id` →
```json
{
  "id": "CAM-001",
  "name": "Boiler Unit 1",
  "location": "Boiler",
  "rtsp": "rtsp://192.168.2.100:554/stream1",
  "status": "online" | "violation" | "offline",
  "fps": 24,
  "latency_ms": 28,
  "required_classes": ["no helmet","no glasses","no boots","no gloves","no wearpack"]
}
```

`GET /violations` (supports `?limit`, `?offset`, `?camera_id`, `?location`, `?class_name`, `?date_from`, `?date_to`) →
```json
{
  "items": [
    {
      "id": 1023,
      "camera_id": "CAM-002",
      "camera_name": "Boiler Unit 2",
      "location": "Boiler",
      "timestamp": "2026-08-04T08:23:14Z",
      "missing_apd": ["no helmet", "no gloves"],
      "snapshot_path": "/snapshots/violation_1023.jpg",
      "confidence": 0.87
    }
  ],
  "total": 247
}
```

`GET /violations/recent?limit=15` → returns array directly (not wrapped):
```json
[ { "id": ..., "camera_id": ..., ... } ]
```

`GET /analytics/violations-by-class?location=Boiler` →
```json
[
  { "class_name": "no helmet",  "count": 23 },
  { "class_name": "no glasses", "count": 8 },
  { "class_name": "no boots",   "count": 4 },
  { "class_name": "no gloves",  "count": 12 },
  { "class_name": "no wearpack","count": 1 }
]
```

`GET /analytics/cameras-recap` →
```json
[
  {
    "camera_id": "CAM-002",
    "name": "Boiler Unit 2",
    "location": "Boiler",
    "status": "violation",
    "total_violations": 47
  }
]
```

### 4.3 Allowed YOLO class names — exact strings

The DB and API **must** store these English strings. The FE translates them to Indonesian at display time. Do not rename them.

```
person, helmet, glasses, boots, gloves, wearpack,
no helmet, no glasses, no boots, no gloves, no wearpack
```

### 4.4 Master locations (FE dropdown uses these)

`Boiler`, `Coal Handling`, `Turbin`, `Switchyard`, `Control Room`. New locations can be added but these 5 are referenced in the FE filter.

---

## 5. Architectural rules

### 5.1 One Jetson, multiple cameras
The Jetson pulls all RTSP streams assigned to it via GStreamer (or DeepStream — preferred), runs inference, and **POSTs detection batches to the FastAPI server**. The browser never connects to the Jetson directly.

### 5.2 Batched writes only
Jetson must **batch detections** and POST them every 1-2 seconds per active camera. Per-detection POSTs will overwhelm the DB and LAN. Use either:
- A simple aggregation buffer (drop single-detection violations on fast-moving persons, keep "person seen without helmet for ≥1 second" only), **or**
- A violation-only emit (only POST when a violation is detected for ≥N consecutive frames)

Either is fine. Single-frame noise on every detected person is not fine.

### 5.3 Snapshot handling
When a violation event is emitted, save the annotated frame (with bounding boxes drawn). Upload to server's `/snapshots/` directory. Store the relative path in `snapshot_path`. Snapshots older than 30 days should be purged by a cron job.

### 5.4 Status semantics
- `online` = stream is alive, no current violation in last 10s
- `violation` = stream is alive, **active** violation (someone currently without APD)
- `offline` = stream unreachable for >10 seconds

Cameras in `offline` status must not crash the inference loop.

### 5.5 Don't trust the FE for security
The FE has hardcoded demo credentials in `src/context/AuthContext.jsx`. **The backend must implement proper auth independently.** FE changes are out of scope for Antigravity — assume the FE will be patched separately, but don't depend on its current auth.

---

## 6. Database schema (Postgres)

```sql
CREATE TABLE cameras (
  id           VARCHAR(32) PRIMARY KEY,        -- 'CAM-001'
  name         VARCHAR(128) NOT NULL,
  location     VARCHAR(64)  NOT NULL,
  rtsp         TEXT,
  status       VARCHAR(16)  NOT NULL DEFAULT 'offline',
  fps          INTEGER      NOT NULL DEFAULT 0,
  latency_ms   INTEGER,
  required_classes JSONB    NOT NULL DEFAULT '["no helmet","no glasses","no boots","no gloves","no wearpack"]',
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE violations (
  id            BIGSERIAL PRIMARY KEY,
  camera_id     VARCHAR(32) NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  timestamp     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  missing_apd   JSONB       NOT NULL,            -- ["no helmet","no gloves"]
  confidence    REAL        NOT NULL,
  snapshot_path TEXT,
  INDEX idx_violations_timestamp (timestamp DESC),
  INDEX idx_violations_camera     (camera_id, timestamp DESC)
);

CREATE TABLE users (
  id            SERIAL PRIMARY KEY,
  username      VARCHAR(64)  UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,           -- bcrypt
  name          VARCHAR(128) NOT NULL,
  role          VARCHAR(16)  NOT NULL,           -- 'admin' | 'manager' | 'operator'
  avatar        VARCHAR(2),
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INT REFERENCES users(id),
  action      VARCHAR(64)  NOT NULL,            -- 'camera.add' / 'camera.delete' / 'rules.update' / 'login'
  target      VARCHAR(128),
  details     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Seed three users on first run:
- `admin` / bcrypt of `PLN@Admin2024` (rotate immediately after first login)
- `k3spv` / bcrypt of `PLN@K3spv2024`
- `operator` / bcrypt of `PLN@Ops2024`

These passwords are temporary. PLN must rotate them before any real use.

---

## 7. Authentication spec

`POST /auth/login` →
```json
{ "username": "admin", "password": "..." }
```
Returns:
```json
{ "access_token": "<jwt>", "expires_in": 28800, "user": { "username": "...", "name": "...", "role": "admin" } }
```

- HS256 JWT, 8h expiry
- Every other endpoint requires `Authorization: Bearer <token>`
- Role checks on camera add/delete (admin only) and rule update (admin or manager)

---

## 8. Demo deliverables (what to show Antigravity in writing)

By the end of the demo milestone, the following must be demonstrable on real hardware:

1. ✅ Jetson Orin Nano boots, runs `jetson_clocks` to max performance mode
2. ✅ TensorRT engine file present (`.engine` or `.plan`), built from YOLOv8n/s ONNX
3. ✅ Inference loop running, logging ≥4 FPS per stream to stdout
4. ✅ GStreamer (or DeepStream) pulling 2 RTSP streams concurrently
5. ✅ Detection of `person`, `helmet`, `glasses`, `boots`, `gloves`, `wearpack` confirmed on real frames (with bounding boxes visualized)
6. ✅ Violation emission POST hitting FastAPI server (logged in DB)
7. ✅ Snapshot saved to server, accessible via HTTP
8. ✅ Frontend dashboard at `192.168.2.115:8000` showing live violation feed from these 2 cameras
9. ✅ Failure mode: pulling one RTSP cable → camera goes `offline` in FE within 30s, inference loop continues

---

## 9. Production scale considerations

When PLN scales from 2 → 25 cameras, the following must already work without rework:

- **Adding a camera** is a single API call (`POST /cameras`), no config file edits
- **Health endpoint** must report accurate camera count and Jetson latency
- **Time-series queries** on `violations` table (for analytics) must be indexed properly — see schema
- **Snapshot retention**: 30-day rolling purge job
- **Audit log**: every config change is logged with user and timestamp
- **Horizontal Jetson scaling**: a second Jetson must be addable without code changes (assignment of cameras-to-Jetson lives in DB, not code)

---

## 10. Non-negotiable security baseline

Even though the system is LAN-isolated, the following is required:

- All API endpoints (except `/auth/login` and `/health`) require JWT
- Passwords are bcrypt-hashed (cost ≥ 12), never stored or logged in plain text
- HTTPS on the FastAPI server with a self-signed cert (LAN trust)
- Snapshots stored outside any public dir; served only via authed endpoint
- Jetson: disable root SSH login, run inference as a non-root user, no internet egress
- All deps pinned in `requirements.txt` with hashes (`pip install --require-hashes`)
- Audit log enabled by default

---

## 11. Project layout (suggested)

```
/opt/pantau-apd/
├── server/                  # FastAPI app
│   ├── app/
│   │   ├── main.py
│   │   ├── routers/
│   │   ├── models.py
│   │   ├── auth.py
│   │   └── db.py
│   ├── tests/
│   ├── requirements.txt
│   └── Dockerfile
├── inference/               # Jetson code
│   ├── pipeline.py          # GStreamer / DeepStream pipeline
│   ├── detector.py          # TensorRT wrapper
│   ├── emitter.py           # POSTs to server
│   ├── watchdog.py          # RTSP health checks
│   └── README.md
├── models/
│   ├── yolov8n.engine       # prebuilt TensorRT engine
│   └── calibration.cache    # if INT8
├── snapshots/               # written by server, served via authed route
└── docs/
```

---

## 12. Out of scope for Antigravity

- Frontend (React) — already built, not changing
- Public internet exposure — explicitly prohibited
- Mobile app / tablet-native UI — not in PRD
- Multi-tenancy / multi-site — single site only
- Advanced analytics (time-of-day heatmaps, predicted risk) — future feature
- Face recognition / identity tracking — explicitly forbidden, do not add

---

## 13. Timeline sketch (proposed, please confirm)

| Week | Milestone |
|---|---|
| 1 | TensorRT engine built, single-stream inference on 1 demo feed, ≥20 FPS |
| 2 | 2 concurrent RTSP streams stable, FastAPI stub with health + cameras endpoints |
| 3 | Violation DB + snapshot upload + FE can see them (end-to-end with 2 cams) |
| 4 | Auth (JWT), audit log, role checks, hardening pass |
| 5 | Load test with simulated 5-camera workload, bug fixes |
| 6 | Buffer, deployment docs, handover |

Adjust as needed but **week 3 is the integration milestone — nothing after that matters if FE can't see real violations by end of week 3.**

---

## 14. Open questions to confirm with Antigravity before kickoff

1. Will you use **DeepStream** or roll a custom GStreamer pipeline?
2. TensorRT precision target: **FP16** (safer accuracy) or **INT8** (max throughput, requires calibration dataset)?
3. How is **model versioning** handled — does the same engine get re-deployed when retrained, or do you keep both?
4. Where does **snapshot cleanup** live — Jetson cron, server cron, or Postgres job?
5. **Timezone**: are timestamps stored UTC and rendered in Asia/Jakarta (WIB) on FE? Server must store UTC.
6. Who handles **DB backups** — is there a managed Postgres already, or do you set one up?
7. Network for first deployment: is `192.168.2.115` reachable from the Jetson's physical location?

---

## 15. Contact / escalation

- FE owner: [your name]
- ML owner: [MLE name]
- Sponsor: PLN UBP Semarang K3 division
- Network/infra: PLN IT (must be looped in before day 1)
