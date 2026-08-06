# PANTAU APD Inference — Jetson Setup Guide

Real-time PPE detection pipeline for Nvidia Jetson Orin Nano 8GB.

## Hardware requirements

| Item | Spec |
|------|------|
| Device | Nvidia Jetson Orin Nano 8GB |
| JetPack | 6.x (includes TensorRT, CUDA, cuDNN) |
| Storage | ≥ 32GB (model + snapshots) |
| Network | Gigabit LAN, same VLAN as cameras |

## Performance targets

| Metric | Target | Hard floor |
|--------|--------|-----------|
| Inference engine | TensorRT FP16 | Must use TRT — PyTorch gives ~3 FPS |
| Input resolution | 640 × 640 | Do NOT use 1280 — 4× slower |
| Per-camera FPS | ≥ 4 FPS | Lower = missing violations |
| Simultaneous streams | ≥ 2 (demo), 5 (production) | |

## Setup steps

### 1. Flash Jetson and max performance

```bash
# Run after boot:
sudo jetson_clocks
# Verify:
tegrastats
```

### 2. Build TensorRT engine (must run ON this Jetson)

```bash
# Copy yolov8n_apd.onnx to Jetson first, then:
trtexec --onnx=/opt/pantau-apd/models/yolov8n_apd.onnx \
        --saveEngine=/opt/pantau-apd/models/yolov8n_apd.engine \
        --fp16 \
        --workspace=1024

# Benchmark — confirm ≥ 20 FPS throughput
trtexec --loadEngine=/opt/pantau-apd/models/yolov8n_apd.engine \
        --warmUp=500 --iterations=200 --avgRuns=200
```

Expected output (single stream): `mean = ~33.5ms = ~30 FPS`

### 3. Run inference

```bash
cd /opt/pantau-apd/inference
python3 main.py
# You should see per-camera FPS printed every second:
# [CAM-001] FPS=4.1 | dets=3 | infer=28ms
# [CAM-002] FPS=3.9 | dets=1 | infer=30ms
```

### 4. YOLO class mapping

If you retrain the model, update `CLASS_MAP` in `config.py` to match the
**exact integer class IDs** your training used. The DB/FE always use the
English label strings — never change those.

## Files

| File | Purpose |
|------|---------|
| `main.py` | Entry point — loads cameras, runs inference loop |
| `detector.py` | TensorRT wrapper, preprocessing, NMS |
| `pipeline.py` | GStreamer RTSP pipeline (one thread per camera) |
| `emitter.py` | Batched violation emitter (snapshot + HTTP POST) |
| `watchdog.py` | Camera offline detection + server status sync |
| `config.py` | All tunable parameters |

## Troubleshooting

**FPS is below 4:**
- Confirm `jetson_clocks` is running
- Ensure you're using TRT engine, not raw PyTorch
- Check `tegrastats` for thermal throttling

**Stream keeps disconnecting:**
- Confirm RTSP URL is correct: `ffplay rtsp://...` from Jetson
- Check PoE switch — camera may be underpowered
- Try `protocols=tcp` in GStreamer pipeline (already default)

**Violations not appearing on FE:**
- Check server is reachable: `curl http://192.168.2.115:8000/health`
- Check service key matches in both `.env` files
- Check `journalctl -u pantau-apd-jetson -f` for emitter errors
