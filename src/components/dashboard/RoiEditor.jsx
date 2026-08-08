import { useState, useEffect, useRef, useCallback } from 'react';
import { MapPin, RotateCcw, Undo2, Save, RefreshCw, Check, ImageOff } from 'lucide-react';
import { getViolations, fetchSnapshotBlob, updateCameraRoi } from '../../services/api';

// Used to scale saved coordinates back to native resolution when no
// reference snapshot has been captured yet for this camera.
const DEFAULT_FRAME_WIDTH = 1920;
const DEFAULT_FRAME_HEIGHT = 1080;

/**
 * Polygon ROI ("danger zone") editor — draws over a reference snapshot of
 * the camera so an admin/manager can mark the area violations should be
 * detected in. Click to add points (3+ to close the shape), Undo/Reset to
 * fix mistakes, then Save converts canvas coordinates to the image's
 * native resolution before sending to the backend.
 */
export default function RoiEditor({ camera, onSaved }) {
  const containerRef = useRef(null);
  const imgRef = useRef(null);

  const [refImage, setRefImage] = useState(null);   // object URL or absolute URL
  const [refSource, setRefSource] = useState(null);  // 'rtsp' | 'violation' | null
  const [imgLoading, setImgLoading] = useState(true);
  const [naturalSize, setNaturalSize] = useState({ width: DEFAULT_FRAME_WIDTH, height: DEFAULT_FRAME_HEIGHT });
  const [displaySize, setDisplaySize] = useState({ width: 0, height: 0 });

  const [points, setPoints] = useState([]);          // display-space [x,y] pairs
  const [isActive, setIsActive] = useState(camera.roi_enabled ?? false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(false);

  // ── Reference frame: prefer the dedicated calibration snapshot the edge
  //    engine uploads specifically for ROI drawing (camera.snapshot_url —
  //    already an absolute URL, served from its own /snapshots/ static
  //    mount), fall back to the most recent violation's photo if that
  //    doesn't exist yet (e.g. no camera has come online since setup). ──
  useEffect(() => {
    let mounted = true;
    let objectUrl = null;
    setImgLoading(true);

    (async () => {
      if (camera.snapshot_url) {
        setRefImage(camera.snapshot_url);
        setRefSource('snapshot');
        setImgLoading(false);
        return;
      }

      const res = await getViolations({ camera_id: camera.id, limit: 1 });
      const latest = (res?.items ?? res ?? [])[0];
      if (!mounted) return;
      if (latest?.snapshot_path) {
        const blobUrl = await fetchSnapshotBlob(latest.snapshot_path);
        if (!mounted) return;
        objectUrl = blobUrl;
        setRefImage(blobUrl ?? latest.snapshot_path);
        setRefSource('violation');
      }
      setImgLoading(false);
    })();

    return () => { mounted = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [camera.id, camera.snapshot_url]);

  // ── Seed existing ROI (native-res) scaled into display space once we know both sizes.
  //    roi_points has no accompanying frame_width/frame_height from the backend — it's
  //    stored in the native pixel space of whatever snapshot it was drawn against, so we
  //    scale using the current reference image's own natural size. ──
  useEffect(() => {
    if (!displaySize.width || !naturalSize.width || !camera.roi_points?.length) return;
    const scaleX = displaySize.width / naturalSize.width;
    const scaleY = displaySize.height / naturalSize.height;
    setPoints(camera.roi_points.map(([x, y]) => [x * scaleX, y * scaleY]));
    // Only seed once, when the display surface first becomes available.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    setPoints((prev) => [...prev, [x, y]]);
    setSaved(false);
  }, []);

  const undoLast = () => setPoints((prev) => prev.slice(0, -1));
  const reset = () => { setPoints([]); setSaved(false); };

  const handleSave = async () => {
    if (points.length < 3) return;
    setSaving(true);
    setSaveError(false);
    // roi_points are stored in the reference image's native pixel space —
    // scale display-space clicks up to that before sending.
    const scaleX = displaySize.width ? naturalSize.width / displaySize.width : 1;
    const scaleY = displaySize.height ? naturalSize.height / displaySize.height : 1;
    const roiPoints = points.map(([x, y]) => [Math.round(x * scaleX), Math.round(y * scaleY)]);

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

  const svgPoints = points.map(([x, y]) => `${x},${y}`).join(' ');

  return (
    <div className="glass-card p-4">
      <div className="section-header mb-1">
        <MapPin className="w-3.5 h-3.5 text-amber-400" />
        ROI Kawasan Berbahaya
        <span className="badge-warning text-[9px] ml-1">Manager</span>
      </div>
      <p className="text-[10px] text-slate-500 mb-3">
        Klik pada gambar untuk menandai titik sudut area. Minimal 3 titik untuk membentuk kawasan.
        Deteksi pelanggaran di luar area ini akan diabaikan saat ROI aktif.
      </p>

      {/* Active toggle — its own row so it doesn't compete with the title for space */}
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

      {/* Reference image + polygon overlay */}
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
              Belum ada snapshot untuk kalibrasi. Titik akan disimpan berdasarkan resolusi standar
              {' '}{DEFAULT_FRAME_WIDTH}×{DEFAULT_FRAME_HEIGHT}.
            </p>
          </div>
        )}

        {points.length > 0 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            {points.length >= 3 && (
              <polygon points={svgPoints} fill="rgba(251,191,36,0.25)" stroke="#FBBF24" strokeWidth="2" />
            )}
            {points.length > 0 && points.length < 3 && (
              <polyline points={svgPoints} fill="none" stroke="#FBBF24" strokeWidth="2" />
            )}
            {points.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="4" fill="#FBBF24" stroke="#0B0F19" strokeWidth="1.5" />
            ))}
          </svg>
        )}
      </div>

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
        <span className="text-[10px] text-slate-600 ml-auto font-mono">{points.length} titik</span>
      </div>

      <button
        onClick={handleSave}
        disabled={points.length < 3 || saving}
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
