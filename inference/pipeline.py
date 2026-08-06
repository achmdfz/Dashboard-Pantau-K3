"""
GStreamer RTSP pipeline manager.

Creates one GStreamer pipeline per camera using:
  rtspsrc → rtph264depay → h264parse → nvv4l2decoder (hardware) → nvvidconv → appsink

Each camera runs in its own thread. Frames are deposited into a per-camera
queue at INFERENCE_FPS Hz (not the full 25 FPS stream rate).

Dependencies (JetPack 6.x):
    gstreamer1.0-tools gstreamer1.0-plugins-good gstreamer1.0-plugins-bad
    python3-gst-1.0 (pygobject)
"""

import logging
import queue
import threading
import time
from dataclasses import dataclass, field
from typing import Optional

import numpy as np

try:
    import gi
    gi.require_version("Gst", "1.0")
    from gi.repository import Gst, GLib
    Gst.init(None)
    GST_AVAILABLE = True
except Exception:
    GST_AVAILABLE = False
    logging.warning("[pipeline] GStreamer not available — using dummy frames.")

from config import INFERENCE_FPS, OFFLINE_THRESHOLD_SEC, RECONNECT_INTERVAL_SEC

logger = logging.getLogger(__name__)

FRAME_QUEUE_MAX = 4   # don't let the queue grow unbounded


@dataclass
class CameraStream:
    camera_id: str
    rtsp_url: str
    frame_queue: queue.Queue = field(default_factory=lambda: queue.Queue(maxsize=FRAME_QUEUE_MAX))
    last_frame_time: float = field(default_factory=time.time)
    is_alive: bool = True

    @property
    def is_offline(self) -> bool:
        return (time.time() - self.last_frame_time) > OFFLINE_THRESHOLD_SEC


class PipelineManager:
    """
    Manages GStreamer pipelines for multiple RTSP cameras.

    Usage:
        mgr = PipelineManager()
        mgr.add_camera("CAM-001", "rtsp://192.168.2.100:554/stream1")
        frame = mgr.get_frame("CAM-001")   # returns np.ndarray or None
        mgr.stop_all()
    """

    def __init__(self) -> None:
        self._streams: dict[str, CameraStream] = {}
        self._threads: dict[str, threading.Thread] = {}
        self._lock = threading.Lock()

        if GST_AVAILABLE:
            # GLib main loop runs in background for GStreamer bus callbacks
            self._loop = GLib.MainLoop()
            self._loop_thread = threading.Thread(
                target=self._loop.run, daemon=True, name="gst-main-loop"
            )
            self._loop_thread.start()

    # ── Public API ──────────────────────────────────────────────────────────────

    def add_camera(self, camera_id: str, rtsp_url: str) -> None:
        with self._lock:
            if camera_id in self._streams:
                return
            stream = CameraStream(camera_id=camera_id, rtsp_url=rtsp_url)
            self._streams[camera_id] = stream

        t = threading.Thread(
            target=self._run_camera_thread,
            args=(stream,),
            daemon=True,
            name=f"cam-{camera_id}",
        )
        t.start()
        with self._lock:
            self._threads[camera_id] = t
        logger.info(f"[pipeline] Started stream thread for {camera_id} → {rtsp_url}")

    def get_frame(self, camera_id: str) -> Optional[np.ndarray]:
        """Non-blocking. Returns latest frame or None if no frame ready."""
        stream = self._streams.get(camera_id)
        if stream is None:
            return None
        try:
            return stream.frame_queue.get_nowait()
        except queue.Empty:
            return None

    def is_camera_offline(self, camera_id: str) -> bool:
        stream = self._streams.get(camera_id)
        return stream is None or stream.is_offline

    def stop_all(self) -> None:
        for stream in self._streams.values():
            stream.is_alive = False
        if GST_AVAILABLE and hasattr(self, "_loop"):
            self._loop.quit()

    # ── Internal ────────────────────────────────────────────────────────────────

    def _run_camera_thread(self, stream: CameraStream) -> None:
        """Thread body: creates/destroys pipeline, reconnects on failure."""
        while stream.is_alive:
            try:
                self._run_pipeline(stream)
            except Exception as e:
                logger.error(f"[pipeline] {stream.camera_id} crashed: {e}")
            if stream.is_alive:
                logger.info(
                    f"[pipeline] {stream.camera_id} disconnected — "
                    f"retrying in {RECONNECT_INTERVAL_SEC}s"
                )
                time.sleep(RECONNECT_INTERVAL_SEC)

    def _run_pipeline(self, stream: CameraStream) -> None:
        if not GST_AVAILABLE:
            self._run_dummy_pipeline(stream)
            return

        # Hardware-accelerated pipeline for Jetson
        pipeline_str = (
            f"rtspsrc location={stream.rtsp_url} latency=100 protocols=tcp ! "
            f"rtph264depay ! h264parse ! nvv4l2decoder ! "
            f"nvvidconv ! video/x-raw,format=BGRx ! "
            f"videoconvert ! video/x-raw,format=BGR ! "
            f"videorate max-rate={INFERENCE_FPS} ! "
            f"appsink name=sink emit-signals=true max-buffers=1 drop=true sync=false"
        )

        pipeline = Gst.parse_launch(pipeline_str)
        sink = pipeline.get_by_name("sink")
        sink.connect("new-sample", self._on_new_sample, stream)

        bus = pipeline.get_bus()
        bus.add_signal_watch()
        bus.connect("message", self._on_bus_message, stream, pipeline)

        pipeline.set_state(Gst.State.PLAYING)
        logger.info(f"[pipeline] {stream.camera_id} pipeline PLAYING")

        # Block until stream dies or is_alive becomes False
        while stream.is_alive and not stream.is_offline:
            time.sleep(0.5)

        pipeline.set_state(Gst.State.NULL)
        logger.info(f"[pipeline] {stream.camera_id} pipeline stopped")

    def _on_new_sample(self, sink, stream: CameraStream):
        """GStreamer callback — called for each decoded frame."""
        sample = sink.emit("pull-sample")
        if sample is None:
            return Gst.FlowReturn.ERROR

        buf = sample.get_buffer()
        caps = sample.get_caps()
        struct = caps.get_structure(0)
        w = struct.get_value("width")
        h = struct.get_value("height")

        success, mapinfo = buf.map(Gst.MapFlags.READ)
        if not success:
            return Gst.FlowReturn.ERROR

        try:
            frame = np.frombuffer(mapinfo.data, dtype=np.uint8).reshape((h, w, 3))
            stream.last_frame_time = time.time()
            # Non-blocking put — drop frame if inference thread is busy
            try:
                stream.frame_queue.put_nowait(frame.copy())
            except queue.Full:
                pass
        finally:
            buf.unmap(mapinfo)

        return Gst.FlowReturn.OK

    def _on_bus_message(self, bus, message, stream: CameraStream, pipeline) -> None:
        t = message.type
        if t == Gst.MessageType.ERROR:
            err, _ = message.parse_error()
            logger.error(f"[pipeline] {stream.camera_id} GStreamer error: {err}")
            pipeline.set_state(Gst.State.NULL)
        elif t == Gst.MessageType.EOS:
            logger.warning(f"[pipeline] {stream.camera_id} EOS received")
            pipeline.set_state(Gst.State.NULL)

    def _run_dummy_pipeline(self, stream: CameraStream) -> None:
        """Generates synthetic noise frames when GStreamer is unavailable (dev mode)."""
        logger.info(f"[pipeline] {stream.camera_id} running in DUMMY mode")
        frame_interval = 1.0 / INFERENCE_FPS
        while stream.is_alive:
            frame = np.random.randint(0, 50, (480, 640, 3), dtype=np.uint8)
            stream.last_frame_time = time.time()
            try:
                stream.frame_queue.put_nowait(frame)
            except queue.Full:
                pass
            time.sleep(frame_interval)
