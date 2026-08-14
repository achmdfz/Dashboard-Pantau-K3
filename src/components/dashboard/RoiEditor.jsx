import { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, RotateCcw, Undo2, Save, RefreshCw, Check, ImageOff, BoxSelect } from 'lucide-react';
import { getViolations, fetchSnapshotBlob, updateCameraRoi, resolveSnapshotUrl } from '../../services/api';

const DEFAULT_FRAME_WIDTH = 1920;
const DEFAULT_FRAME_HEIGHT = 1080;

/**
 * Diagonal Rectangle ROI editor — draws a 2-corner diagonal rectangle over a
 * reference snapshot so users only need 2 clicks: (x1, y1) top-left and (x2, y2)
 * bottom-right. Converts into 4 rectangle corners for backend/ML compatibility.
 */
export default function RoiEditor({ camera, onSaved }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);

  const [refImage, setRefImage] = useState(null);
  const [refSource, setRefSource] = useState(null);
  const [imgLoading, setImgLoading] = useState(true);
  const [naturalSize, setNaturalSize] = useState({ width: DEFAULT_FRAME_WIDTH, height: DEFAULT_FRAME_HEIGHT });
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 });

  const [points, setPoints] = useState([]); // Array of up to 2 display-space [x, y] points
  const [isActive, setIsActive] = useState(camera.roi_enabled ?? false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    setImgLoading(true);

    (async () => {
      // 1. Prioritas Utama: Snapshot Kalibrasi AI dari snapshot_url
      if (camera.snapshot_url) {
        const resolved = resolveSnapshotUrl(camera.snapshot_url);
        setRefImage(resolved);
        setRefSource('snapshot');
        setImgLoading(false);
        return;
      }

      // 2. Fallback 1: last_violation_image jika disuplai langsung
      if (camera.last_violation_image) {
        setRefImage(camera.last_violation_image);
        setRefSource('violation');
        setImgLoading(false);
        return;
      }

      // 3. Fallback 2: Pelanggaran terbaru dari API
      const res = await getViolations({ camera_id: camera.id, limit: 1 });
      const latest = (res?.items ?? res ?? [])[0];
      if (!mounted) return;
      if (latest?.snapshot_path) {
        const blobUrl = await fetchSnapshotBlob(latest.snapshot_path);
        if (!mounted) return;
        objectUrl = blobUrl;
        setRefImage(blobUrl ?? latest.snapshot_path);
        setRefSource('violation');
      } else {
        setRefImage(null);
        setRefSource(null);
      }
      setImgLoading(false);
    })();

    return () => { mounted = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [camera.id, camera.snapshot_url, camera.last_violation_image]);

  // Seed existing ROI (extract min/max corners if 4 points exist)
  useEffect(() => {
    if (!displaySize.width || !naturalSize.width || !camera.roi_points?.length) return;
    const scaleX = displaySize.width / naturalSize.width;
    const scaleY = displaySize.height / naturalSize.height;

    const xs = camera.roi_points.map(p => p[0]);
    const ys = camera.roi_points.map(p => p[1]);
    const minX = Math.min(...xs) * scaleX;
    const maxX = Math.max(...xs) * scaleX;
    const minY = Math.min(...ys) * scaleY;
    const maxY = Math.max(...ys) * scaleY;

    if (minX !== maxX && minY !== maxY) {
      setPoints([[minX, minY], [maxX, maxY]]);
    } else {
      setPoints(camera.roi_points.slice(0, 2).map(([x, y]) => [x * scaleX, y * scaleY]));
    }
  }, [displaySize.width, displaySize.height, naturalSize.width, naturalSize.height]);

  const handleImgLoad = () => {
    const img = imgRef.current;
    if (!img) return;
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
    setDisplaySize({ width: img.clientWidth, height: img.clientHeight });
  };

  const handleContainerClick = useCallback((e) => {
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);
    
    setPoints((prev) => {
      if (prev.length >= 2) return [[x, y]]; // Reset and start new rectangle
      return [...prev, [x, y]];
    });
    setSaved(false);
  }, []);

  const undoLast = () => setPoints((prev) => prev.slice(0, -1));
  const reset = () => { setPoints([]); setSaved(false); };

  // Calculate rectangle bounds
  let rectBounds = null;
  if (points.length === 2) {
    const x1 = Math.min(points[0][0], points[1][0]);
    const x2 = Math.max(points[0][0], points[1][0]);
    const y1 = Math.min(points[0][1], points[1][1]);
    const y2 = Math.max(points[0][1], points[1][1]);
    rectBounds = { x: x1, y: y1, w: x2 - x1, h: y2 - y1, x1, y1, x2, y2 };
  }

  // Native coordinates for ML communication display
  let nativeDiagText = null;
  if (rectBounds && displaySize.width && displaySize.height) {
    const scaleX = naturalSize.width / displaySize.width;
    const scaleY = naturalSize.height / displaySize.height;
    const nx1 = Math.round(rectBounds.x1 * scaleX);
    const ny1 = Math.round(rectBounds.y1 * scaleY);
    const nx2 = Math.round(rectBounds.x2 * scaleX);
    const ny2 = Math.round(rectBounds.y2 * scaleY);
    nativeDiagText = `[(${nx1}, ${ny1}), (${nx2}, ${ny2})]`;
  }

  const handleSave = async () => {
    if (!rectBounds) return;
    setSaving(true);
    setSaveError(false);

    const scaleX = displaySize.width ? naturalSize.width / displaySize.width : 1;
    const scaleY = displaySize.height ? naturalSize.height / displaySize.height : 1;

    const nx1 = Math.round(rectBounds.x1 * scaleX);
    const ny1 = Math.round(rectBounds.y1 * scaleY);
    const nx2 = Math.round(rectBounds.x2 * scaleX);
    const ny2 = Math.round(rectBounds.y2 * scaleY);

    // 4 corner points of rectangle for backend / ML compatibility
    const roiPoints = [
      [nx1, ny1],
      [nx2, ny1],
      [nx2, ny2],
      [nx1, ny2],
    ];

    const result = await updateCameraRoi(camera.id, {
      roiEnabled: isActive,
      roiPoints,
      frameWidth: naturalSize.width,
      frameHeight: naturalSize.height,
    });
    setSaving(false);
    if (!result) {
      setSaveError(true);
      setTimeout(() => setSaveError(false), 3000);
      return;
    }
    setSaved(true);
    onSaved?.({ roi_points: roiPoints, roi_enabled: isActive });
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="glass-card p-4">
      <div className="section-header mb-1">
        <MapPin className="w-3.5 h-3.5 text-amber-400" />
        ROI Kawasan Berbahaya (Persegi)
        <span className="badge-warning text-[9px] ml-1">Manager</span>
      </div>
      <p className="text-[10px] text-slate-500 mb-3">
        Klik <strong>2 titik diagonal</strong> pada gambar (Sudut Kiri-Atas & Kanan-Bawah) untuk membuat area ROI persegi panjang.
      </p>

      {/* Active toggle */}
      <button
        onClick={() => { setIsActive((a) => !a); setSaved(false); }}
        className={`w-full flex items-center gap-2.5 px-3 py-2 mb-3 rounded-lg border
                     text-left transition-all duration-150
                     ${isActive
                       ? 'bg-emerald-500/8 border-emerald-500/30 text-emerald-400'
                       : 'bg-slate-800/30 border-slate-800 text-slate-500 hover:border-slate-700'}`}
      >
        <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0
                          transition-all duration-150
                          ${isActive ? 'bg-emerald-500 border-emerald-500' : 'border-slate-600'}`}>
          {isActive && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
        </div>
        <span className="text-xs font-medium">Aktifkan Filter ROI</span>
      </button>

      {/* Reference image + Rectangle overlay */}
      <div
        ref={containerRef}
        onClick={handleContainerClick}
        className="relative w-full aspect-video rounded-lg bg-slate-900 border border-slate-800
                   overflow-hidden cursor-crosshair select-none"
        style={{ background: 'repeating-linear-gradient(-45deg,#0F172A,#0F172A 10px,#0B0F19 10px,#0B0F19 20px)' }}
      >
        {imgLoading ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <RefreshCw className="w-5 h-5 text-sky-400 animate-spin opacity-50" />
          </div>
        ) : refImage ? (
          <>
            <img
              ref={imgRef}
              src={refImage}
              onLoad={handleImgLoad}
              onError={() => {
                console.warn('⚠️ [RoiEditor] Snapshot image failed to load, clearing refImage to trigger fallback');
                setRefImage(null);
                setRefSource(null);
              }}
              alt="Referensi kalibrasi ROI"
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
              draggable={false}
            />
            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded text-[9px] font-medium
                              bg-black/60 text-slate-300 pointer-events-none">
              {refSource === 'snapshot' ? 'Snapshot kalibrasi dari Edge Engine' : 'Dari pelanggaran terakhir'}
            </span>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center opacity-30 text-center px-4">
            <ImageOff className="w-8 h-8 text-sky-400 mb-1" />
            <p className="text-[10px] text-sky-400">
              Belum ada snapshot untuk kalibrasi. Resolusi standar
              {' '}{DEFAULT_FRAME_WIDTH}×{DEFAULT_FRAME_HEIGHT}.
            </p>
          </div>
        )}

        {/* SVG Drawing Layer */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          {/* Render first click point */}
          {points.length === 1 && (
            <circle cx={points[0][0]} cy={points[0][1]} r="5" fill="#FBBF24" stroke="#0B0F19" strokeWidth="2" />
          )}

          {/* Render Completed Rectangle */}
          {rectBounds && (
            <g>
              <rect
                x={rectBounds.x}
                y={rectBounds.y}
                width={rectBounds.w}
                height={rectBounds.h}
                fill="rgba(251,191,36,0.25)"
                stroke="#FBBF24"
                strokeWidth="2"
                strokeDasharray="4 2"
              />
              <circle cx={rectBounds.x1} cy={rectBounds.y1} r="5" fill="#FBBF24" stroke="#0B0F19" strokeWidth="1.5" />
              <circle cx={rectBounds.x2} cy={rectBounds.y2} r="5" fill="#FBBF24" stroke="#0B0F19" strokeWidth="1.5" />
            </g>
          )}
        </svg>

        {/* Instruction Badge inside canvas */}
        <div className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/75 backdrop-blur-md text-[10px] text-amber-400 font-mono flex items-center gap-1.5 pointer-events-none">
          <BoxSelect className="w-3 h-3 text-amber-400" />
          {points.length === 0 && 'Klik titik 1 (Sudut Kiri-Atas)'}
          {points.length === 1 && 'Klik titik 2 (Sudut Kanan-Bawah)'}
          {points.length === 2 && 'Persegi Selesai (Klik lagi untuk atur ulang)'}
        </div>
      </div>

      {/* Coordinate & ML Communication Info */}
      {nativeDiagText && (
        <div className="mt-2.5 p-2 rounded bg-slate-900/90 border border-slate-800 flex items-center justify-between text-[11px] font-mono">
          <span className="text-slate-400">Koordinat Diagonal ML:</span>
          <span className="text-sky-400 font-bold">{nativeDiagText}</span>
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-2 mt-3">
        <button
          onClick={undoLast}
          disabled={points.length === 0}
          className="btn-ghost text-xs flex items-center gap-1.5 disabled:opacity-30"
        >
          <Undo2 className="w-3.5 h-3.5" /> Urungkan
        </button>
        <button
          onClick={reset}
          disabled={points.length === 0}
          className="btn-ghost text-xs flex items-center gap-1.5 disabled:opacity-30"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset
        </button>
        <span className="text-[10px] text-slate-500 ml-auto font-mono">
          {points.length}/2 titik diagonal
        </span>
      </div>

      <button
        onClick={handleSave}
        disabled={!rectBounds || saving}
        className={`w-full flex items-center justify-center gap-2 py-2 mt-2 rounded-lg
                     font-semibold text-sm transition-all duration-200 disabled:opacity-40
                     ${saved ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
                       : saveError ? 'bg-rose-500/20 border border-rose-500/40 text-rose-400'
                       : 'btn-primary'}`}
      >
        {saving ? (
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
        ) : saved ? (
          <Check className="w-3.5 h-3.5" />
        ) : saveError ? (
          <ImageOff className="w-3.5 h-3.5" />
        ) : (
          <Save className="w-3.5 h-3.5" />
        )}
        {saving ? 'Menyimpan...' : saved ? 'ROI Tersimpan!' : saveError ? 'Gagal menyimpan — coba lagi' : 'Simpan ROI Persegi'}
      </button>
    </div>
  );
}
