"""
TensorRT YOLOv8 inference wrapper.

Loads a pre-built .engine file (FP16, 640x640) and runs inference on BGR frames.
The engine MUST be built on the Jetson itself — it is device-specific.

Build command (run on Jetson, after exporting ONNX from Ultralytics):
    trtexec --onnx=yolov8n_apd.onnx \
            --saveEngine=yolov8n_apd.engine \
            --fp16 \
            --workspace=512  # MB

Dependencies (Jetson JetPack 6.x includes these):
    tensorrt, pycuda, numpy, opencv-python
"""

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import cv2
import numpy as np

try:
    import tensorrt as trt
    import pycuda.autoinit  # noqa: F401 — must import to initialise CUDA context
    import pycuda.driver as cuda
    TRT_AVAILABLE = True
except ImportError:
    TRT_AVAILABLE = False
    logging.warning("[detector] TensorRT not available — running in MOCK mode.")

from config import (
    CLASS_MAP,
    CONFIDENCE_THRESHOLD,
    INPUT_SIZE,
    IOU_THRESHOLD,
    VIOLATION_CLASSES,
)

logger = logging.getLogger(__name__)


@dataclass
class Detection:
    class_id: int
    class_name: str
    confidence: float
    x1: int
    y1: int
    x2: int
    y2: int
    track_id: int = 0   # populated by tracker in main.py; 0 = untracked

    @property
    def is_violation(self) -> bool:
        return self.class_name in VIOLATION_CLASSES


class TRTDetector:
    """
    Wraps a TensorRT engine for YOLOv8 inference.

    Usage:
        detector = TRTDetector("/opt/pantau-apd/models/yolov8n_apd.engine")
        detections = detector.infer(bgr_frame)
    """

    def __init__(self, engine_path: Path) -> None:
        if not TRT_AVAILABLE:
            logger.warning("[detector] TRT not available — infer() will return mock data.")
            self._mock = True
            return
        self._mock = False

        logger.info(f"[detector] Loading TensorRT engine: {engine_path}")
        self._logger = trt.Logger(trt.Logger.WARNING)
        runtime = trt.Runtime(self._logger)

        with open(engine_path, "rb") as f:
            self._engine = runtime.deserialize_cuda_engine(f.read())

        self._context = self._engine.create_execution_context()

        # Allocate host + device buffers
        self._inputs, self._outputs, self._bindings, self._stream = \
            self._allocate_buffers()

        logger.info("[detector] Engine loaded successfully.")

    def _allocate_buffers(self):
        inputs, outputs, bindings = [], [], []
        stream = cuda.Stream()

        for binding in self._engine:
            size = trt.volume(self._engine.get_binding_shape(binding))
            dtype = trt.nptype(self._engine.get_binding_dtype(binding))
            host_mem = cuda.pagelocked_empty(size, dtype)
            device_mem = cuda.mem_alloc(host_mem.nbytes)
            bindings.append(int(device_mem))
            if self._engine.binding_is_input(binding):
                inputs.append({"host": host_mem, "device": device_mem})
            else:
                outputs.append({"host": host_mem, "device": device_mem})

        return inputs, outputs, bindings, stream

    def _preprocess(self, frame: np.ndarray) -> np.ndarray:
        """Resize to INPUT_SIZE, convert BGR→RGB, normalise to [0,1], add batch dim."""
        img = cv2.resize(frame, (INPUT_SIZE, INPUT_SIZE))
        img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
        img = img.astype(np.float32) / 255.0
        img = img.transpose(2, 0, 1)        # HWC → CHW
        img = np.ascontiguousarray(img[np.newaxis, :])  # add batch dimension
        return img

    def _postprocess(
        self, output: np.ndarray, orig_h: int, orig_w: int
    ) -> list[Detection]:
        """
        Parse YOLOv8 output tensor and apply NMS.
        YOLOv8 output shape: [1, 4+num_classes, num_anchors] (transposed after ultralytics export).
        """
        # output is [batch, 4+num_cls, num_anchors]; squeeze batch
        pred = output.squeeze(0).T   # [num_anchors, 4+num_cls]

        # Extract boxes + scores
        boxes_raw = pred[:, :4]
        scores = pred[:, 4:]

        class_ids = np.argmax(scores, axis=1)
        confidences = scores[np.arange(len(class_ids)), class_ids]

        mask = confidences >= CONFIDENCE_THRESHOLD
        boxes_raw = boxes_raw[mask]
        confidences = confidences[mask]
        class_ids = class_ids[mask]

        if len(boxes_raw) == 0:
            return []

        # Convert cx,cy,w,h → x1,y1,x2,y2 (normalised → pixel)
        scale_x = orig_w / INPUT_SIZE
        scale_y = orig_h / INPUT_SIZE

        x1 = (boxes_raw[:, 0] - boxes_raw[:, 2] / 2) * scale_x
        y1 = (boxes_raw[:, 1] - boxes_raw[:, 3] / 2) * scale_y
        x2 = (boxes_raw[:, 0] + boxes_raw[:, 2] / 2) * scale_x
        y2 = (boxes_raw[:, 1] + boxes_raw[:, 3] / 2) * scale_y

        boxes_xywh = np.stack([x1, y1, x2 - x1, y2 - y1], axis=1)

        # Apply NMS per class
        detections: list[Detection] = []
        for cls_id in np.unique(class_ids):
            cls_mask = class_ids == cls_id
            indices = cv2.dnn.NMSBoxes(
                boxes_xywh[cls_mask].tolist(),
                confidences[cls_mask].tolist(),
                CONFIDENCE_THRESHOLD,
                IOU_THRESHOLD,
            )
            if len(indices) == 0:
                continue
            for i in indices.flatten():
                idx = np.where(cls_mask)[0][i]
                detections.append(Detection(
                    class_id=int(cls_id),
                    class_name=CLASS_MAP.get(int(cls_id), f"cls_{cls_id}"),
                    confidence=float(confidences[idx]),
                    x1=int(x1[idx]), y1=int(y1[idx]),
                    x2=int(x2[idx]), y2=int(y2[idx]),
                ))

        return detections

    def infer(self, frame: np.ndarray) -> list[Detection]:
        """Run inference on a single BGR frame. Thread-safe (separate contexts)."""
        if self._mock:
            return []   # no-op in mock mode

        h, w = frame.shape[:2]
        blob = self._preprocess(frame)

        # Copy input to device
        np.copyto(self._inputs[0]["host"], blob.ravel())
        cuda.memcpy_htod_async(
            self._inputs[0]["device"], self._inputs[0]["host"], self._stream
        )

        # Execute
        self._context.execute_async_v2(
            bindings=self._bindings, stream_handle=self._stream.handle
        )

        # Copy output from device
        cuda.memcpy_dtoh_async(
            self._outputs[0]["host"], self._outputs[0]["device"], self._stream
        )
        self._stream.synchronize()

        raw = self._outputs[0]["host"].reshape(1, -1, INPUT_SIZE * INPUT_SIZE // 16)
        return self._postprocess(raw, h, w)


def draw_detections(frame: np.ndarray, detections: list[Detection]) -> np.ndarray:
    """Draw bounding boxes + labels on a copy of frame. Returns annotated copy."""
    out = frame.copy()
    for d in detections:
        color = (0, 0, 220) if d.is_violation else (0, 200, 80)
        cv2.rectangle(out, (d.x1, d.y1), (d.x2, d.y2), color, 2)
        label = f"{d.class_name} {d.confidence:.0%}"
        (lw, lh), baseline = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        cv2.rectangle(out, (d.x1, d.y1 - lh - baseline - 4), (d.x1 + lw, d.y1), color, -1)
        cv2.putText(out, label, (d.x1, d.y1 - baseline - 2),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    return out
