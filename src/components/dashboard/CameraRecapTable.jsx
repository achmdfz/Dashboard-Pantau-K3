import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { TrendingUp, ChevronRight } from 'lucide-react';
import { getCameraRecap } from '../../services/api';
import { dataEvents, EVENTS } from '../../services/dataEvents';

function StatusDot({ status }) {
  if (status === 'violation') return <span className="dot-violation" />;
  if (status === 'offline') return <span className="dot-offline" />;
  if (status === 'online') return <span className="dot-online" />;
  return <span title="Status tidak tersedia" className="w-2 h-2 rounded-full bg-slate-500" />;
}

export default function CameraRecapTable() {
  const [cameras, setCameras] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const fetchRecap = useCallback(async () => {
    const data = await getCameraRecap();
    if (data) setCameras(data);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchRecap();
    const interval = setInterval(fetchRecap, 15000);
    const unsub = dataEvents.on(EVENTS.CAMERAS_CHANGED, fetchRecap);
    return () => { clearInterval(interval); unsub(); };
  }, [fetchRecap]);

  const sorted = [...cameras].sort((a, b) => b.total_violations - a.total_violations);


  return (
    <div className="glass-card flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center px-4 pt-4 pb-3 dark:border-slate-800 border-slate-200 border-b flex-shrink-0">
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-semibold dark:text-slate-200 text-slate-800">Rekap per Kamera</h3>
        </div>
      </div>

      {/* Table Header */}
      <div className="grid grid-cols-[1fr_84px_44px] gap-2 px-4 py-2
                       dark:border-slate-800 border-slate-200 border-b
                       text-[10px] font-semibold uppercase tracking-wider
                       dark:text-slate-600 text-slate-400 flex-shrink-0">
        <span>Kamera</span>
        <span className="text-right">Lokasi</span>
        <span className="text-right w-12">Total</span>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {loading ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 rounded-lg dark:bg-slate-800/50 bg-slate-200/50 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="divide-y dark:divide-slate-800/50 divide-slate-200/70">
            {sorted.map((cam) => {
              return (
                <button
                  key={cam.camera_id}
                  id={`recap-row-${cam.camera_id}`}
                  onClick={() => navigate(`/camera/${cam.camera_id}`)}
                  className="w-full grid grid-cols-[1fr_84px_44px] gap-2 px-4 py-3
                             text-left dark:hover:bg-slate-800/40 hover:bg-slate-100/70
                             transition-colors group"
                >
                  {/* Camera Info */}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 mb-1">
                      <StatusDot status={cam.status} />
                      <span className="text-xs font-semibold truncate min-w-0 dark:text-slate-200 text-slate-800">
                        {cam.name}
                      </span>
                    </div>
                    <span className="text-[9px] text-sky-400 font-mono block">{cam.camera_id}</span>
                  </div>

                  {/* Location badge */}
                  <div className="self-center min-w-0">
                     <span
                       title={cam.location}
                       className="block text-[10px] dark:text-slate-500 text-slate-600
                                  dark:bg-slate-800 bg-slate-100 px-2 py-0.5 rounded truncate"
                     >
                       {cam.location}
                     </span>
                  </div>

                  {/* Violation count */}
                  <div className="flex items-center justify-end gap-1 self-center">
                     <span className="text-sm font-bold font-mono dark:text-slate-300 text-slate-700">
                      {cam.total_violations}
                    </span>
                    <ChevronRight className="w-3 h-3 dark:text-slate-700 text-slate-400 group-hover:text-slate-400 transition-colors" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
