import { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, RotateCcw, Undo2, Save, RefreshCw, Check, ImageOff, BoxSelect, Trash2 } from 'lucide-react';
import { getViolations, fetchSnapshotBlob, updateCameraRoi, resolveSnapshotUrl, deleteCameraRoi, getCameraSnapshotUrl } from '../../services/api';

const DEFAULT_FRAME_WIDTH = 1920;
const DEFAULT_FRAME_HEIGHT = 1080;

/**
 * Quadrilateral ROI editor — lets the user click 3 or 4 free corners on a
 * reference snapshot. Backend requires ≥3 points to enable ROI.
 */
export default function RoiEditor({ camera, onSaved }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);

  const [refImage, setRefImage] = useState(null);
  const [refSource, setRefSource] = useState(null);
  const [imgLoading, setImgLoading] = useState(true);
  const [naturalSize, setNaturalSize] = useState({ width: DEFAULT_FRAME_WIDTH, height: DEFAULT_FRAME_HEIGHT });
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 });

  const [points, setPoints] = useState([]); // Array of 3-4 display-space [x, y] corners (free quad)
  const [isActive, setIsActive] = useState(camera.roi_enabled ?? false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    setImgLoading(true);

    (async () => {
      // 1. Prioritas utama: snapshot kalibrasi AI dari backend snapshot_url.
      if (camera.snapshot_url) {
        const resolved = resolveSnapshotUrl(camera.snapshot_url);
        setRefImage(resolved);
        setRefSource('snapshot');
        setImgLoading(false);
        return;
      }

      // 2. Fallback: Live Snapshot dari Local Stream Proxy jika RTSP aktif
      if (camera.rtsp) {
        setRefImage(getCameraSnapshotUrl(camera.id));
        setRefSource('snapshot');
        setImgLoading(false);
        return;
      }

      // 3. Fallback: last_violation_image jika disuplai langsung
      if (camera.last_violation_image) {
        setRefImage(camera.last_violation_image);
        setRefSource('violation');
        setImgLoading(false);
        return;
      }

      // 4. Fallback: Pelanggaran terbaru dari API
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

  // Seed existing ROI: project every saved vertex 1:1 into display space.
  useEffect(() => {
    if (!displaySize.width || !naturalSize.width || !camera.roi_points?.length) return;
    const scaleX = displaySize.width / naturalSize.width;
    const scaleY = displaySize.height / naturalSize.height;
    setPoints(camera.roi_points.slice(0, 4).map(([x, y]) => [x * scaleX, y * scaleY]));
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
      if (prev.length >= 4) return [[x, y]]; // Restart quad after 4 corners placed
      return [...prev, [x, y]];
    });
    setSaved(false);
  }, []);

  const undoLast = () => setPoints((prev) => prev.slice(0, -1));
  const reset = () => { setPoints([]); setSaved(false); setConfirmClear(false); };

  // Has existing ROI from database (not just currently drawn)
  const hasExistingRoi = camera.roi_points?.length > 0 || camera.roi_enabled;

  const handleClearRoi = async () => {
    if (!confirmClear) { setConfirmClear(true); return; }
    setClearing(true);
    const result = await deleteCameraRoi(camera.id);
    setClearing(false);
    setConfirmClear(false);
    if (result) {
      setPoints([]);
      setIsActive(false);
      setSaved(false);
      onSaved?.({ roi_points: [], roi_enabled: false });
    } else {
      setSaveError(true);
      setTimeout(() => setSaveError(false), 3000);
    }
  };

  // Polygon validity: backend requires ≥3 points to enable ROI.
  const hasMinPoints = points.length >= 3;

  // Native coordinates for ML communication display
  let nativePointsText = null;
  if (hasMinPoints && displaySize.width && displaySize.height) {
    const scaleX = naturalSize.width / displaySize.width;
    const scaleY = naturalSize.height / displaySize.height;
    const np = points.map(([x, y]) => `(${Math.round(x * scaleX)}, ${Math.round(y * scaleY)})`);
    nativePointsText = `[${np.join(', ')}]`;
  }

  const handleSave = async () => {
    if (!hasMinPoints) return;
    setSaving(true);
    setSaveError(false);

    const scaleX = displaySize.width ? naturalSize.width / displaySize.width : 1;
    const scaleY = displaySize.height ? naturalSize.height / displaySize.height : 1;

    // Send user's vertices verbatim — no rectangle derivation.
    const roiPoints = points.map(([x, y]) => [
      Math.round(x * scaleX),
      Math.round(y * scaleY),
    ]);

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
        ROI Kawasan Berbahaya
        <span className="badge-warning text-[9px] ml-1">Manager</span>
      </div>
      <p className="text-[10px] text-slate-500 mb-3">
        Klik <strong>3 atau 4 titik</strong> pada gambar untuk menggambar area ROI segi empat bebas (tidak harus persegi).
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
          {/* Render in-progress / completed polygon */}
          {points.length >= 2 && (
            <polygon
              points={points.map(([x, y]) => `${x},${y}`).join(' ')}
              fill="rgba(251,191,36,0.25)"
              stroke="#FBBF24"
              strokeWidth="2"
              strokeDasharray="4 2"
            />
          )}
          {/* Per-vertex markers */}
          {points.map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="5"
              fill="#FBBF24"
              stroke="#0B0F19"
              strokeWidth={points.length === 1 && i === 0 ? 2 : 1.5}
            />
          ))}
        </svg>

        {/* Instruction Badge inside canvas */}
        <div className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/75 backdrop-blur-md text-[10px] text-amber-400 font-mono flex items-center gap-1.5 pointer-events-none">
          <BoxSelect className="w-3 h-3 text-amber-400" />
          {points.length === 0 && 'Klik titik 1 (sudut pertama)'}
          {points.length === 1 && 'Klik titik 2'}
          {points.length === 2 && 'Klik titik 3 — atau Simpan'}
          {points.length === 3 && 'Klik titik 4 — atau Simpan'}
          {points.length === 4 && 'Selesai — klik lagi untuk ulang'}
        </div>
      </div>

      {/* Coordinate & ML Communication Info */}
      {nativePointsText && (
        <div className="mt-2.5 p-2 rounded bg-slate-900/90 border border-slate-800 flex items-center justify-between text-[11px] font-mono">
          <span className="text-slate-400">Koordinat Polygon ML:</span>
          <span className="text-sky-400 font-bold">{nativePointsText}</span>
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
          {points.length}/4 titik
        </span>
      </div>

      {/* Hapus ROI — destructive action with confirmation */}
      {hasExistingRoi && (
        <div className={`p-2.5 rounded-lg border transition-all duration-300 mt-2
                         ${confirmClear
                           ? 'border-rose-500/50 bg-rose-500/8'
                           : 'dark:border-slate-800 border-slate-200 bg-transparent'}`}>
          {confirmClear && (
            <div className="flex items-start gap-2 mb-2">
              <Trash2 className="w-3.5 h-3.5 text-rose-400 flex-shrink-0 mt-0.5" />
              <p className="text-[10px] text-rose-400 leading-relaxed">
                ROI akan dihapus permanen. Deteksi pelanggaran akan berlaku di <strong>seluruh frame</strong> kamera.
              </p>
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={handleClearRoi}
              disabled={clearing}
              className={`flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-200 active:scale-95
                         ${confirmClear
                           ? 'bg-rose-600 hover:bg-rose-500 text-white'
                           : 'dark:bg-slate-800/50 bg-slate-100 dark:text-slate-500 text-slate-500 dark:hover:bg-rose-900/30 hover:bg-rose-50 dark:hover:text-rose-400 hover:text-rose-600 border dark:border-slate-700 border-slate-200'}`}
            >
              {clearing ? (
                <><RefreshCw className="w-3 h-3 animate-spin" />Menghapus...</>
              ) : confirmClear ? (
                <><Trash2 className="w-3 h-3" />Konfirmasi Hapus ROI</>
              ) : (
                <><Trash2 className="w-3 h-3" />Hapus ROI</>
              )}
            </button>
            {confirmClear && (
              <button
                onClick={() => setConfirmClear(false)}
                className="text-[10px] dark:text-slate-500 text-slate-500 hover:text-slate-300 underline transition-colors px-2 py-1.5"
              >
                Batal
              </button>
            )}
          </div>
        </div>
      )}

      <button
        onClick={handleSave}
        disabled={!hasMinPoints || saving}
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
        {saving ? 'Menyimpan...' : saved ? 'ROI Tersimpan!' : saveError ? 'Gagal menyimpan — coba lagi' : 'Simpan ROI'}
      </button>
    </div>
  );
}
