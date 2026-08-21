import { useState, useEffect, useRef } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { getRecentViolations, getViolations } from '../../services/api';
import { CLASS_LABELS_ID } from '../../constants/masterClasses';
import ViolationDetailModal from './ViolationDetailModal';
import { dataEvents, EVENTS } from '../../services/dataEvents';

function timeAgo(isoString) {
  const diff = Math.floor((Date.now() - new Date(isoString)) / 1000);
  if (diff < 60) return `${diff}d lalu`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}j lalu`;
  return new Date(isoString).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

function ViolationEntry({ violation, isNew, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex gap-2.5 p-2.5 rounded-lg border border-rose-500/20 text-left
                     bg-rose-500/5 hover:bg-rose-500/10 hover:border-rose-500/40
                     transition-colors duration-150 ${isNew ? 'animate-ticker' : ''}`}
    >
      {/* Icon */}
      <div className="flex-shrink-0 w-7 h-7 rounded-lg bg-rose-500/15 border border-rose-500/30
                      flex items-center justify-center mt-0.5">
        <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
      </div>

      {/* Content */}
      <div className="min-w-0 flex-1">
        {/* Camera name + time */}
        <div className="flex items-center justify-between gap-1 mb-1">
          <span className="text-xs font-semibold text-sky-400 truncate">{violation.camera_name}</span>
          <div className="flex items-center gap-1 flex-shrink-0">
            <Clock className="w-2.5 h-2.5 text-slate-600" />
            <span className="text-[10px] text-slate-500 font-mono whitespace-nowrap">
              {timeAgo(violation.timestamp)}
            </span>
          </div>
        </div>

        {/* Location */}
        <p className="text-[10px] text-slate-500 mb-1.5">{violation.location}</p>

        {/* Missing APD Tags */}
        <div className="flex flex-wrap gap-1">
          {[...new Set(violation.missing_apd)].map((cls) => (
            <span key={cls} className="badge-violation text-[9px] px-1.5 py-0.5">
              {CLASS_LABELS_ID[cls] ?? cls}
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

/** @param {{ cameraId?: string, locations?: Set<string> }} props — cameraId scopes to one camera (Camera Detail page); locations scopes to a set of areas (Dashboard filter) */
export default function ViolationFeed({ cameraId, locations } = {}) {
  const [violations, setViolations] = useState([]);
  const [newIds, setNewIds] = useState(new Set());
  const [selected, setSelected] = useState(null);
  const prevIdsRef = useRef(new Set());
  const containerRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    prevIdsRef.current = new Set();
    setViolations([]);

    const poll = async () => {
      const data = cameraId
        ? (await getViolations({ camera_id: cameraId, limit: 15 }))?.items
        : await getRecentViolations(15);
      if (!mounted || !data) return;

      const incoming = Array.isArray(data) ? data : data.items ?? [];
      const prevIds = prevIdsRef.current;
      const freshIds = new Set(incoming.filter(v => !prevIds.has(v.id)).map(v => v.id));

      setViolations(incoming);
      setNewIds(freshIds);
      prevIdsRef.current = new Set(incoming.map(v => v.id));

      if (freshIds.size > 0) {
        setTimeout(() => setNewIds(new Set()), 600);
      }
    };

    poll();
    const interval = setInterval(poll, 15000);
    const unsub1 = dataEvents.on(EVENTS.VIOLATIONS_CHANGED, poll);
    const unsub2 = dataEvents.on(EVENTS.CAMERAS_CHANGED, poll);
    return () => { mounted = false; clearInterval(interval); unsub1(); unsub2(); };
  }, [cameraId]);

  const visibleViolations = locations && locations.size > 0
    ? violations.filter(v => locations.has(v.location))
    : violations;
  const totalToday = visibleViolations.length;

  return (
    <div className="glass-card flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2
                       dark:border-slate-800 border-slate-200 border-b flex-shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-1.5 h-4 rounded-full bg-rose-500" style={{ boxShadow: '0 0 6px #F43F5E' }} />
          <span className="text-xs font-semibold dark:text-slate-200 text-slate-800 uppercase tracking-wider">Feed Pelanggaran</span>
        </div>
        <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/20">
          <span className="text-xs font-bold text-rose-400">{totalToday}</span>
          <span className="text-[10px] text-slate-500">hari ini</span>
        </div>
      </div>

      {/* Scrollable list */}
      <div
        ref={containerRef}
        className="flex-1 overflow-y-auto p-2.5 space-y-2 min-h-0"
      >
        {visibleViolations.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-8">
            <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/20
                            flex items-center justify-center mb-3">
              <AlertTriangle className="w-5 h-5 text-emerald-500" />
            </div>
            <p className="text-xs text-slate-500">Tidak ada pelanggaran</p>
            <p className="text-[10px] text-slate-600 mt-1">Semua area dalam kondisi patuh</p>
          </div>
        ) : (
          visibleViolations.map((v) => (
            <ViolationEntry
              key={v.id}
              violation={v}
              isNew={newIds.has(v.id)}
              onClick={() => setSelected(v)}
            />
          ))
        )}
      </div>

      {selected && (
        <ViolationDetailModal violation={selected} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}
