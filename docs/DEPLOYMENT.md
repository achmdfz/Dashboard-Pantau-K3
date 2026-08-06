# PANTAU APD — Deployment Guide
# PT PLN Indonesia Power UBP Semarang

---

## Prerequisites

- [ ] PLN IT has confirmed `192.168.2.0/24` VLAN isolation — **no external access**
- [ ] x86 Linux server reachable at `192.168.2.115` with Docker + docker-compose installed
- [ ] Jetson Orin Nano 8GB flashed with JetPack 6.x
- [ ] IP cameras reachable at their RTSP URLs from the Jetson
- [ ] SSH access to both server and Jetson

---

## Step 1 — Generate secrets (x86 server)

```bash
# Postgres password
python3 -c "import secrets; print(secrets.token_urlsafe(32))"

# JWT secret
python3 -c "import secrets; print(secrets.token_hex(32))"

# Jetson service key (same value goes on both server and Jetson)
python3 -c "import secrets; print(secrets.token_hex(24))"
```

Save these — you won't see them again.

---

## Step 2 — Generate self-signed TLS cert (x86 server)

```bash
sudo openssl req -x509 -nodes -days 3650 -newkey rsa:2048 \
  -keyout /etc/ssl/private/pantau-apd.key \
  -out /etc/ssl/certs/pantau-apd.crt \
  -subj "/CN=192.168.2.115/O=PLN UBP Semarang"
```

---

## Step 3 — Deploy server (x86 server)

```bash
# Clone / copy project
sudo mkdir -p /opt/pantau-apd/server /opt/pantau-apd/snapshots /opt/pantau-apd/frontend
sudo useradd -r -d /opt/pantau-apd -s /sbin/nologin pln
sudo chown -R pln:pln /opt/pantau-apd

# Copy server code
sudo cp -r /path/to/project/server /opt/pantau-apd/

# Create .env from template
sudo cp /opt/pantau-apd/server/.env.example /opt/pantau-apd/server/.env
sudo nano /opt/pantau-apd/server/.env   # fill in the secrets from Step 1

# Run DB migrations and seed
cd /opt/pantau-apd/server
docker-compose up -d postgres
sleep 5
DATABASE_URL="postgresql+asyncpg://..." python3 -m alembic upgrade head
DATABASE_URL="postgresql+asyncpg://..." python3 seed.py

# Start the server
docker-compose up -d
```

---

## Step 4 — Deploy Nginx (x86 server)

```bash
sudo apt install -y nginx
sudo cp /opt/pantau-apd/nginx/nginx.conf /etc/nginx/sites-available/pantau-apd
sudo ln -sf /etc/nginx/sites-available/pantau-apd /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

---

## Step 5 — Build and deploy Frontend (x86 server)

```bash
# On a dev machine with node installed:
cd /path/to/project   # the React app root
npm run build

# Copy dist to server
scp -r dist/ pln@192.168.2.115:/opt/pantau-apd/frontend/dist/
```

The Nginx config serves the FE from `/opt/pantau-apd/frontend/dist/`.

---

## Step 6 — Build TensorRT engine (Jetson, must run ON the device)

```bash
# Install Ultralytics on Jetson (or export ONNX on a workstation and copy)
pip3 install ultralytics

# Export YOLOv8n to ONNX (run on workstation, then copy .onnx to Jetson)
yolo export model=yolov8n_apd.pt format=onnx imgsz=640

# Copy ONNX to Jetson
scp yolov8n_apd.onnx pln@<jetson-ip>:/opt/pantau-apd/models/

# ON the Jetson: build TensorRT FP16 engine
sudo mkdir -p /opt/pantau-apd/models
trtexec --onnx=/opt/pantau-apd/models/yolov8n_apd.onnx \
        --saveEngine=/opt/pantau-apd/models/yolov8n_apd.engine \
        --fp16

# Benchmark — must report ≥ 20 FPS mean throughput
trtexec --loadEngine=/opt/pantau-apd/models/yolov8n_apd.engine \
        --warmUp=500 --iterations=100
```

> **Important**: The `.engine` file is device-specific. Never copy an engine built on
> one Jetson to another — rebuild it on each device.

---

## Step 7 — Deploy inference pipeline (Jetson)

```bash
# Create pln user on Jetson
sudo useradd -r -d /opt/pantau-apd -s /sbin/nologin pln
sudo mkdir -p /opt/pantau-apd/inference /opt/pantau-apd/models
sudo chown -R pln:pln /opt/pantau-apd

# Copy inference code
sudo cp -r /path/to/project/inference /opt/pantau-apd/

# Create .env for Jetson
sudo tee /opt/pantau-apd/inference/.env << 'EOF'
SERVER_URL=http://192.168.2.115:8000
JETSON_SERVICE_KEY=<same key as server .env>
MODEL_PATH=/opt/pantau-apd/models/yolov8n_apd.engine
INFERENCE_FPS=4
EOF

# Install Python deps
pip3 install requests==2.32.3

# Test single run (verify FPS output to stdout)
cd /opt/pantau-apd/inference
python3 main.py

# Install as systemd service
sudo cp /opt/pantau-apd/systemd/pantau-apd-jetson.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable pantau-apd-jetson
sudo systemctl start pantau-apd-jetson
sudo journalctl -u pantau-apd-jetson -f   # watch logs
```

---

## Step 8 — Install server as systemd service (x86 server)

```bash
sudo cp /opt/pantau-apd/systemd/pantau-apd-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable pantau-apd-server
sudo systemctl start pantau-apd-server
```

---

## Step 9 — Install snapshot purge cron (x86 server)

```bash
sudo cp /opt/pantau-apd/cron/purge_snapshots.sh /usr/local/bin/
sudo chmod +x /usr/local/bin/purge_snapshots.sh
echo "0 2 * * * pln /usr/local/bin/purge_snapshots.sh >> /var/log/pantau-purge.log 2>&1" \
  | sudo tee /etc/cron.d/pantau-apd
```

---

## Step 10 — Rotate default passwords (MANDATORY)

Log in to `https://192.168.2.115` with each default account and immediately change passwords:

| Username | Default password |
|----------|-----------------|
| admin | PLN@Admin2024 |
| k3spv | PLN@K3spv2024 |
| operator | PLN@Ops2024 |

These are one-time bootstrap credentials. They are also the first audit log entry.

---

## Smoke test checklist

```bash
# From any machine on 192.168.2.0/24:

# 1. Health (public)
curl -k https://192.168.2.115/health

# 2. Login
TOKEN=$(curl -k -s -X POST https://192.168.2.115/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"PLN@Admin2024"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")

# 3. Cameras
curl -k -H "Authorization: Bearer $TOKEN" https://192.168.2.115/cameras

# 4. Recent violations
curl -k -H "Authorization: Bearer $TOKEN" https://192.168.2.115/violations/recent

# 5. Dashboard reachable
curl -k -I https://192.168.2.115/
```

---

## Failure mode test (§8.9 of handoff)

1. Unplug physical RTSP cable from one camera
2. Wait 10–30 seconds
3. Refresh FE dashboard
4. Confirm camera tile shows "OFFLINE" status
5. Replug cable — camera should recover to "ONLINE" within 15–30s

---

## Adding a camera (production scale)

No config file edits required. Use the FE (Admin role) or API:

```bash
curl -k -X POST https://192.168.2.115/cameras \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "CAM-007",
    "name": "Turbin Hall B",
    "location": "Turbin",
    "rtsp": "rtsp://192.168.2.106:554/stream1"
  }'
```

Restart the Jetson inference service to pick up the new camera:
```bash
sudo systemctl restart pantau-apd-jetson
```

---

## DB Backup (recommended)

```bash
# Add to cron on x86 server:
# 0 3 * * * postgres pg_dump pln_apd_db | gzip > /backup/pln_apd_$(date +%Y%m%d).sql.gz
```

---

## Escalation contacts

- FE owner: [your name]
- ML/Backend owner: [MLE name]
- PLN IT (network): must be looped in before day 1
- PLN K3 sponsor: UBP Semarang K3 division
