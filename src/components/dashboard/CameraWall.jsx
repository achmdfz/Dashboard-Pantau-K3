import { useState, useEffect, useCallback } from 'react';
import { dataEvents, EVENTS } from '../../services/dataEvents';
import { useNavigate } from 'react-router-dom';
import { Maximize2, Wifi, WifiOff, AlertTriangle, CircleHelp } from 'lucide-react';
import { getCameras, getCameraStreamUrl } from '../../services/api';

function StatusBadge({ status }) {
  if (status === 'violation') return (
    <span className="badge-violation inline-flex items-center gap-1 w-fit">
      <AlertTriangle className="w-2.5 h-2.5" />PELANGGARAN
    </span>
  );
  if (status === 'offline') return (
    <span className="badge-offline inline-flex items-center gap-1 w-fit">
      <WifiOff className="w-2.5 h-2.5" />OFFLINE
    </span>
  );
  if (status === 'online') return (
    <span className="badge-compliant inline-flex items-center gap-1 w-fit">
      <Wifi className="w-2.5 h-2.5" />ONLINE
    </span>
  );
  return (
    <span className="badge-offline inline-flex items-center gap-1 w-fit">
      <CircleHelp className="w-2.5 h-2.5" />STATUS N/A
    </span>
  );
}

function CameraCard({ camera, maxWidth }) {
  const navigate = useNavigate();
  const [streamStatus, setStreamStatus] = useState(null);
  const apiStatus = ['online', 'offline', 'violation'].includes(camera.status)
    ? camera.status
    : null;
  const displayStatus = streamStatus === 'offline'
    ? 'offline'
    : streamStatus === 'online'
      ? (apiStatus === 'violation' ? 'violation' : 'online')
      : apiStatus;
  const isOffline = displayStatus === 'offline';
  const hasStream = Boolean(camera.rtsp && !isOffline);

  return (
    <div
      id={`camera-card-${camera.id}`}
      onClick={() => navigate(`/camera/${camera.id}`)}
      className="relative glass-card overflow-hidden cursor-pointer
                 hover:border-sky-500/40 hover:shadow-lg hover:shadow-sky-500/5
                 transition-all duration-300 group"
      style={{ aspectRatio: '16/9', minHeight: '225px', flex: '1 1 360px', maxWidth }}
    >
      {/* ── Video area ── */}
      {isOffline ? (
        <div className="camera-placeholder">
          <WifiOff className="w-8 h-8 text-slate-700" />
          <span className="text-xs text-slate-600 font-medium">NO SIGNAL</span>
        </div>
      ) : hasStream ? (
        <>
          <img
            key={camera.rtsp}
            src={getCameraStreamUrl(camera.id)}
            alt={camera.name}
            onError={() => setStreamStatus('offline')}
            onLoad={() => setStreamStatus('online')}
            className="absolute inset-0 w-full h-full object-cover bg-black"
          />
          {/* Subtle scanline overlay for CCTV aesthetic */}
          <div className="absolute inset-0 opacity-20 pointer-events-none" style={{
            background: 'repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,163,224,0.03) 2px,rgba(0,163,224,0.03) 4px)',
          }} />
          {/* Violation border flash */}
          {camera.status === 'violation' && (
            <div className="absolute inset-0 border-2 border-rose-500/60 rounded-xl animate-pulse pointer-events-none" />
          )}
        </>
      ) : (
        <div className="absolute inset-0 bg-[#0B0F19] flex items-center justify-center overflow-hidden">
          {/* Scanline overlay */}
          <div className="absolute inset-0 opacity-30" style={{
            background: 'repeating-linear-gradient(0deg,transparent,transparent 2px,rgba(0,163,224,0.03) 2px,rgba(0,163,224,0.03) 4px)',
          }} />
          {/* RTSP URL watermark */}
          <div className="flex flex-col items-center gap-1 opacity-20">
            <Wifi className="w-10 h-10 text-sky-400" />
            <span className="text-xs text-sky-400 font-mono">{camera.rtsp?.replace('rtsp://', '') ?? 'STREAM'}</span>
          </div>
          {/* Violation border flash */}
          {camera.status === 'violation' && (
            <div className="absolute inset-0 border-2 border-rose-500/60 rounded-xl animate-pulse pointer-events-none" />
          )}
        </div>
      )}

      {/* ── Overlay: top (ID + status) + bottom (name + stats) ── */}
      <div className="feed-overlay">
        {/* Top row */}
        <div className="flex items-start justify-between">
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono text-pln-glow font-semibold tracking-wider">{camera.id}</span>
            <StatusBadge status={displayStatus} />
          </div>
          {streamStatus === 'online' && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/50">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
              <span className="text-[9px] font-bold text-rose-400 tracking-widest">LIVE</span>
            </div>
          )}
        </div>

        {/* Bottom row */}
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs font-semibold text-white drop-shadow">{camera.name}</p>
            <p className="text-[10px] text-slate-400">{camera.location}</p>
          </div>
          {streamStatus === 'online' && (
            <div className="flex gap-2 font-mono text-[10px] text-slate-400">
              {camera.fps > 0 && (
                <span className="bg-black/50 px-1.5 py-0.5 rounded">
                  <span className="text-sky-400">{camera.fps}</span> FPS
                </span>
              )}
              {camera.latency_ms && (
                <span className="bg-black/50 px-1.5 py-0.5 rounded">
                  <span className={camera.latency_ms > 50 ? 'text-amber-400' : 'text-emerald-400'}>
                    {camera.latency_ms}
                  </span> ms
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Expand icon on hover */}
      <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="p-1 rounded bg-black/60">
          <Maximize2 className="w-3 h-3 text-slate-300" />
        </div>
      </div>
    </div>
  );
}

/** @param {{ locations?: Set<string> }} props — non-empty set scopes the wall to those locations */
export default function CameraWall({ locations } = {}) {
  const [cameras, setCameras] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchCameras = useCallback(async () => {
    const data = await getCameras();
    setCameras(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchCameras();
    const interval = setInterval(fetchCameras, 15000);
    const unsub = dataEvents.on(EVENTS.CAMERAS_CHANGED, fetchCameras);
    return () => { clearInterval(interval); unsub(); };
  }, [fetchCameras]);

  if (loading) {
    return (
      <div className="flex flex-wrap gap-3 animate-pulse">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="rounded-xl dark:bg-slate-800/50 bg-slate-200/50"
               style={{ aspectRatio: '16/9', minHeight: '225px', flex: '1 1 360px', maxWidth: '520px' }} />
        ))}
      </div>
    );
  }

  const visible = locations && locations.size > 0
    ? cameras.filter(cam => locations.has(cam.location))
    : cameras;

  // A handful of results shouldn't sit capped at card-grid width with empty
  // space beside them — let them grow much bigger the fewer there are.
  const cardMaxWidth =
    visible.length === 1 ? '900px' :
    visible.length === 2 ? '640px' :
    '520px';

  return (
    <div
      id="camera-wall"
      className="flex flex-wrap gap-3 justify-center"
    >
      {visible.length === 0 ? (
        <div className="w-full py-12 text-center text-sm text-slate-500">
          Tidak ada kamera di lokasi yang dipilih.
        </div>
      ) : (
        visible.map(cam => (
          <CameraCard key={cam.id} camera={cam} maxWidth={cardMaxWidth} />
        ))
      )}
    </div>
  );
}
