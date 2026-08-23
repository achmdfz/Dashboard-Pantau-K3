import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X, ImageOff } from 'lucide-react';
import { fetchSnapshotBlob } from '../../services/api';
import { CLASS_LABELS_ID } from '../../constants/masterClasses';

/** Detail + evidence modal for a single violation — shared by the live feed and the reports table. */
export default function ViolationDetailModal({ violation, onClose }) {
  const [imgSrc, setImgSrc] = useState(null);
  const [imgLoading, setImgLoading] = useState(false);

  useEffect(() => {
    if (!violation?.snapshot_path) return;
    let objectUrl = null;
    setImgSrc(null);
    setImgLoading(true);
    fetchSnapshotBlob(violation.snapshot_path).then((url) => {
      objectUrl = url;
      // Absolute snapshot URLs (e.g. from the backend camera system's own
      // /static/ host) can't be fetched through the authenticated blob
      // helper — fall back to loading it directly as an <img src>.
      setImgSrc(url ?? violation.snapshot_path);
      setImgLoading(false);
    });
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [violation?.snapshot_path]);

  if (!violation) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="glass-card max-w-lg w-full p-5 space-y-4 animate-slide-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-sm font-bold dark:text-slate-100 text-slate-800">Detail Pelanggaran</h3>
            <p className="text-xs text-slate-500 mt-0.5">#{violation.id} · {violation.camera_name}</p>
          </div>
          <button onClick={onClose} className="btn-ghost p-1.5">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Snapshot image (evidence) */}
        <div className="aspect-video rounded-lg bg-slate-900 border border-slate-800 overflow-hidden
                         flex items-center justify-center"
             style={{ background: 'repeating-linear-gradient(-45deg,#0F172A,#0F172A 10px,#0B0F19 10px,#0B0F19 20px)' }}>
          {imgLoading ? (
            <div className="flex flex-col items-center gap-2 opacity-50">
              <div className="w-6 h-6 border-2 border-sky-400/40 border-t-sky-400 rounded-full animate-spin" />
              <p className="text-[10px] text-sky-400">Memuat bukti...</p>
            </div>
          ) : imgSrc ? (
            <img
              src={imgSrc}
              alt={`Bukti pelanggaran #${violation.id}`}
              className="w-full h-full object-contain"
              onError={() => setImgSrc(null)}
            />
          ) : (
            <div className="text-center opacity-30">
              <ImageOff className="w-10 h-10 text-sky-400 mx-auto mb-1" />
              <p className="text-xs text-sky-400">Bukti tidak tersedia</p>
            </div>
          )}
        </div>

        {/* Details */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <p className="text-slate-500 mb-1">Kamera</p>
            <p className="dark:text-slate-200 text-slate-800 font-medium">{violation.camera_name}</p>
            <p className="text-sky-400 font-mono text-[10px]">{violation.camera_id}</p>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Lokasi</p>
            <p className="dark:text-slate-200 text-slate-800 font-medium">{violation.location}</p>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Waktu</p>
            <p className="dark:text-slate-200 text-slate-800">{new Date(violation.timestamp).toLocaleString('id-ID')}</p>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Confidence</p>
            <p className="dark:text-slate-200 text-slate-800 font-mono">
              {violation.confidence == null ? '—' : `${Math.round(violation.confidence * 100)}%`}
            </p>
          </div>
        </div>

        <div>
          <p className="text-slate-500 text-xs mb-2">Pelanggaran</p>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set(violation.missing_apd)].map((cls) => (
              <span key={cls} className="badge-violation">
                {CLASS_LABELS_ID[cls] ?? cls}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
