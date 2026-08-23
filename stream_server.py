import os
import time
import threading
import cv2
import httpx
from fastapi import FastAPI, HTTPException
from fastapi.responses import StreamingResponse, Response
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
from dotenv import load_dotenv

load_dotenv()

print("[StreamProxy] Initializing application...", flush=True)

app = FastAPI(title="Local APD Stream & Snapshot Proxy")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# NOTE: confirm this matches the real backend host currently in use
# (it's been .115 / .161 / .168 at different points) — override via env var.
BACKEND_API_URL = os.environ.get("VITE_API_BASE_URL", "").rstrip("/")
if not BACKEND_API_URL:
    raise RuntimeError("VITE_API_BASE_URL must be set in .env or the process environment")
_CAMERA_CACHE = {}
_CAMERA_CACHE_TTL = 300

# Reconnect backoff settings — a dead/unreachable camera backs off instead
# of retrying every second forever.
RECONNECT_INITIAL_DELAY = 1.0
RECONNECT_MAX_DELAY = 15.0


class DynamicCameraWorker:
    def __init__(self, camera_id: str, rtsp_url: str):
        self.camera_id = camera_id
        self.rtsp_url = rtsp_url
        self.running = False
        self.thread = None
        self.lock = threading.Lock()
        self.latest_raw_frame = None
        self.latest_jpeg = None
        self.active_clients = 0
        self.last_client_seen = time.time()
        self.snapshot_uploaded = False

    def add_client(self):
        with self.lock:
            self.active_clients += 1
            self.last_client_seen = time.time()
            if not self.running:
                self.running = True
                self.thread = threading.Thread(target=self._run_stream, daemon=True)
                self.thread.start()

    def remove_client(self):
        with self.lock:
            self.active_clients = max(0, self.active_clients - 1)
            self.last_client_seen = time.time()

    def _run_stream(self):
        print(f"[Worker-{self.camera_id}] Connecting to RTSP: {self.rtsp_url}", flush=True)
        os.environ["OPENCV_FFMPEG_CAPTURE_OPTIONS"] = (
            "rtsp_transport;tcp|fflags;nobuffer|flags;low_delay|analyzeduration;1000000|probesize;1000000"
        )
        cap = cv2.VideoCapture(self.rtsp_url, cv2.CAP_FFMPEG)
        cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)

        reconnect_delay = RECONNECT_INITIAL_DELAY

        while self.running:
            with self.lock:
                if self.active_clients == 0 and (time.time() - self.last_client_seen) > 20:
                    print(f"[Worker-{self.camera_id}] Idle timeout reached. Releasing camera.", flush=True)
                    self.running = False
                    break

            if not cap.isOpened():
                print(
                    f"[Worker-{self.camera_id}] Not connected — retrying in {reconnect_delay:.1f}s",
                    flush=True,
                )
                time.sleep(reconnect_delay)
                cap.open(self.rtsp_url, cv2.CAP_FFMPEG)
                reconnect_delay = min(reconnect_delay * 2, RECONNECT_MAX_DELAY)
                continue

            success, frame = cap.read()
            if not success or frame is None:
                # A read failure on an "open" capture usually means the
                # connection dropped — force a reopen next loop and back off
                # the same way, instead of spinning on cap.read() forever.
                print(
                    f"[Worker-{self.camera_id}] Frame read failed — reconnecting in {reconnect_delay:.1f}s",
                    flush=True,
                )
                cap.release()
                time.sleep(reconnect_delay)
                cap = cv2.VideoCapture(self.rtsp_url, cv2.CAP_FFMPEG)
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                reconnect_delay = min(reconnect_delay * 2, RECONNECT_MAX_DELAY)
                continue

            # A good frame came through — reset backoff.
            reconnect_delay = RECONNECT_INITIAL_DELAY

            with self.lock:
                self.latest_raw_frame = frame

            if not self.snapshot_uploaded:
                self.snapshot_uploaded = True
                threading.Thread(target=self._upload_snapshot, args=(frame,), daemon=True).start()

            h, w = frame.shape[:2]
            display = cv2.resize(frame, (960, 540)) if w > 1280 else frame
            ret, buf = cv2.imencode('.jpg', display, [cv2.IMWRITE_JPEG_QUALITY, 70])
            if ret:
                with self.lock:
                    self.latest_jpeg = buf.tobytes()

            time.sleep(0.03)

        cap.release()

    def _upload_snapshot(self, frame):
        try:
            _, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
            files = {"file_snapshot": (f"snapshot_{self.camera_id}.jpg", buf.tobytes(), "image/jpeg")}
            httpx.post(f"{BACKEND_API_URL}/api/v1/kamera/{self.camera_id}/snapshot", files=files, timeout=5.0)
        except Exception as e:
            print(f"[Worker-{self.camera_id}] Snapshot upload error: {e}", flush=True)


WORKERS = {}
WORKERS_LOCK = threading.Lock()


def get_worker(camera_id: str, rtsp_url: str) -> DynamicCameraWorker:
    with WORKERS_LOCK:
        if camera_id not in WORKERS:
            WORKERS[camera_id] = DynamicCameraWorker(camera_id, rtsp_url)
        return WORKERS[camera_id]


async def fetch_rtsp_url(camera_id: str):
    now = time.time()
    if camera_id in _CAMERA_CACHE:
        url, exp = _CAMERA_CACHE[camera_id]
        if now < exp:
            return url

    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            res = await client.get(f"{BACKEND_API_URL}/api/v1/kamera")
            if res.status_code == 200:
                clean_req_id = camera_id.strip().lower().replace("-", "_")
                for cam in res.json():
                    cid = cam.get("id_kamera") or cam.get("camera_id") or ""
                    if str(cid).strip().lower().replace("-", "_") == clean_req_id:
                        rtsp_url = cam.get("rtsp_url")
                        _CAMERA_CACHE[camera_id] = (rtsp_url, now + _CAMERA_CACHE_TTL)
                        return rtsp_url
    except Exception as e:
        print(f"[Proxy] Failed fetching RTSP URL: {e}", flush=True)
    return None


@app.get("/stream/{camera_id}")
async def stream_camera(camera_id: str):
    rtsp_url = await fetch_rtsp_url(camera_id)
    if not rtsp_url:
        raise HTTPException(status_code=404, detail="RTSP URL not found")

    worker = get_worker(camera_id, rtsp_url)
    worker.add_client()

    import asyncio
    async def frame_broadcaster():
        last_sent = None
        try:
            while True:
                with worker.lock:
                    frame_bytes = worker.latest_jpeg

                if frame_bytes and frame_bytes != last_sent:
                    last_sent = frame_bytes
                    yield (
                        b'--frame\r\n'
                        b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n'
                    )
                await asyncio.sleep(0.03)
        finally:
            worker.remove_client()

    return StreamingResponse(
        frame_broadcaster(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={"Cache-Control": "no-cache, no-store, must-revalidate"}
    )


@app.get("/snapshot/{camera_id}")
async def get_snapshot(camera_id: str):
    worker = WORKERS.get(camera_id)
    if worker and worker.latest_raw_frame is not None:
        with worker.lock:
            frame = worker.latest_raw_frame.copy()
        ret, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
        if ret:
            return Response(content=buf.tobytes(), media_type="image/jpeg")

    rtsp_url = await fetch_rtsp_url(camera_id)
    if not rtsp_url:
        raise HTTPException(status_code=404, detail="Camera RTSP not configured")

    cap = cv2.VideoCapture(rtsp_url)
    ret, frame = cap.read()
    cap.release()
    if ret and frame is not None:
        _, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 90])
        return Response(content=buf.tobytes(), media_type="image/jpeg")

    raise HTTPException(status_code=503, detail="Could not capture frame")


@app.get("/health")
def health_check():
    return {"status": "running", "active_workers": list(WORKERS.keys())}


if __name__ == "__main__":
    print("[StreamProxy] Starting proxy on http://127.0.0.1:8080", flush=True)
    uvicorn.run(app, host="0.0.0.0", port=8080, log_level="info")
