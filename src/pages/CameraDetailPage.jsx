import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Wifi, WifiOff, Settings, Save, X, Check, Plus, RefreshCw, Shield, Trash2, AlertTriangle, MapPin, Video,
} from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import RoiEditor from '../components/dashboard/RoiEditor';
import AiStatusControl from '../components/dashboard/AiStatusControl';
import ViolationFeed from '../components/dashboard/ViolationFeed';
import useCameraLocations from '../hooks/useCameraLocations';
import { useAuth, ROLES } from '../context/AuthContext';
import { getCameraById, updateCamera, updateCameraRules, deleteCamera, getCameraStreamUrl } from '../services/api';
import { EQUIPMENT_LABELS_ID, VIOLATION_CLASSES } from '../constants/masterClasses';
import { dataEvents, EVENTS } from '../services/dataEvents';

export default function CameraDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAdmin, isManager } = useAuth();
  const locationOptions = useCameraLocations();

  const [camera, setCamera] = useState(null);
  const [loading, setLoading] = useState(true);
  const [streamStatus, setStreamStatus] = useState(null);
  const [actionError, setActionError] = useState('');

  // Admin edit state
  const [editMode, setEditMode]       = useState(false);
  const [editFields, setEditFields]   = useState({});
  const [saving, setSaving]           = useState(false);
  // Admin delete state
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting]           = useState(false);

  // Manager APD rules state
  const [activeRules, setActiveRules] = useState(new Set());
  const [rulesSaving, setRulesSaving] = useState(false);
  const [rulesSaved, setRulesSaved] = useState(false);
  const [showAddRule, setShowAddRule] = useState(false);
  const addRuleRef = useRef(null);

  // Refetch camera from backend (true server state) and notify other components
  const refreshCamera = useCallback(async () => {
    const fresh = await getCameraById(id);
    if (fresh) {
      setCamera(fresh);
      setEditFields({ id: fresh.id, name: fresh.name, location: fresh.location, rtsp: fresh.rtsp });
      setActiveRules(new Set(fresh.required_classes ?? VIOLATION_CLASSES));
    }
    dataEvents.emit(EVENTS.CAMERAS_CHANGED, { cameraId: id });
  }, [id]);

  useEffect(() => {
    if (!showAddRule) return;
    const onOutsideClick = (e) => { if (addRuleRef.current && !addRuleRef.current.contains(e.target)) setShowAddRule(false); };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [showAddRule]);

  useEffect(() => {
    let mounted = true;
    setStreamStatus(null);
    getCameraById(id).then((data) => {
      if (!mounted || !data) return;
      setCamera(data);
      setEditFields({ id: data.id, name: data.name, location: data.location, rtsp: data.rtsp });
      setActiveRules(new Set(data.required_classes ?? VIOLATION_CLASSES));
      setLoading(false);
    });
    return () => { mounted = false; };
  }, [id]);

  const handleSaveAdmin = async () => {
    setSaving(true);
    setActionError('');
    const result = await updateCamera(id, editFields);
    if (!result) {
      setSaving(false);
      setActionError('Perubahan kamera gagal disimpan.');
      return;
    }
    await refreshCamera();
    setSaving(false);
    setEditMode(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setDeleting(true);
    setActionError('');
    const result = await deleteCamera(id);
    if (!result) {
      setDeleting(false);
      setActionError('Kamera gagal dihapus.');
      return;
    }
    dataEvents.emit(EVENTS.CAMERAS_CHANGED);
    navigate('/', { replace: true });
  };

  const handleSaveRules = async () => {
    setRulesSaving(true);
    setActionError('');
    const result = await updateCameraRules(id, [...activeRules]);
    if (!result) {
      setRulesSaving(false);
      setActionError('Aturan APD gagal disimpan.');
      return;
    }
    await refreshCamera();
    setRulesSaving(false);
    setRulesSaved(true);
    setTimeout(() => setRulesSaved(false), 2000);
  };

  const toggleRule = (cls) => {
    setActiveRules(prev => {
      const next = new Set(prev);
      if (next.has(cls)) next.delete(cls); else next.add(cls);
      return next;
    });
  };

  const streamColRef = useRef(null);
  const [streamHeight, setStreamHeight] = useState(null);
  const [isWideLayout, setIsWideLayout] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsWideLayout(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const el = streamColRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        // Use border-box height (includes padding) so the feed card matches
        // the full stream card height, not just the inner content area.
        const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        setStreamHeight(h);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
    // Re-run when camera loads so the observer captures the card's real height
    // (on first mount the card is still empty / at skeleton height).
  }, [camera?.id]); // eslint-disable-line react-hooks/exhaustive-deps


  if (loading) {
    return (
      <div className="flex flex-col min-h-screen">
        <TopHeader />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-slate-500 animate-pulse text-sm">Memuat data kamera...</div>
        </div>
      </div>
    );
  }

  if (!camera) {
    return (
      <div className="flex flex-col min-h-screen">
        <TopHeader />
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <p className="text-slate-400 mb-3">Kamera tidak ditemukan.</p>
            <button onClick={() => navigate('/')} className="btn-primary">Kembali ke Dashboard</button>
          </div>
        </div>
      </div>
    );
  }

  const apiStatus = ['online', 'offline', 'violation'].includes(camera.status)
    ? camera.status
    : null;
  const displayStatus = streamStatus === 'offline'
    ? 'offline'
    : streamStatus === 'online'
      ? (apiStatus === 'violation' ? 'violation' : 'online')
      : apiStatus;
  const isOffline = displayStatus === 'offline';
  const statusClass = isOffline || !displayStatus
    ? 'badge-offline'
    : displayStatus === 'violation'
      ? 'badge-violation'
      : 'badge-compliant';
  const statusLabel = isOffline
    ? 'OFFLINE'
    : displayStatus === 'violation'
      ? 'PELANGGARAN'
      : displayStatus === 'online'
        ? 'ONLINE'
        : 'STATUS N/A';

  return (
    <div className="flex flex-col min-h-screen">
      <TopHeader />
      <main className="flex-1 p-4 max-w-7xl mx-auto w-full space-y-4 animate-fade-in">
        {actionError && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">{actionError}</div>}

        {/* ── Back + Title ── */}
        <div className="flex items-center gap-3">
          <button
            id="back-btn"
            onClick={() => navigate(-1)}
            className="btn-ghost p-2 -ml-2"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg font-bold dark:text-slate-100 text-slate-900">{camera.name}</h1>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-xs font-mono text-sky-400">{camera.id}</span>
              <span className="text-slate-700">·</span>
              <span className="text-xs text-slate-500">{camera.location}</span>
              <span className={statusClass}>{statusLabel}</span>
            </div>
          </div>
        </div>

        {/* ── 2-column layout: Stream + Config ── */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-4 items-start">

          {/* ── Live Focus Window ── */}
          <div ref={streamColRef} className="glass-card overflow-hidden">
            <div className="section-header px-4 pt-4 pb-2">
              {isOffline ? <WifiOff className="w-3 h-3 text-slate-600" /> : <Wifi className="w-3 h-3 text-sky-400" />}
              Stream Langsung
            </div>
            <div className="relative aspect-video bg-slate-900 mx-4 mb-4 rounded-lg overflow-hidden">
              {isOffline || !camera.rtsp ? (
                <div className="camera-placeholder">
                  <WifiOff className="w-12 h-12 text-slate-700" />
                  <span className="text-sm text-slate-600 font-medium">
                    {isOffline ? 'KAMERA OFFLINE' : 'STREAM BELUM DIKONFIGURASI'}
                  </span>
                  {camera.rtsp && <span className="text-xs text-slate-700">{camera.rtsp}</span>}
                </div>
              ) : (
                <>
                  {/* Live MJPEG stream. The server endpoint pulls RTSP via
                      ffmpeg and returns multipart/x-mixed-replace frames;
                      the <img> tag reloads on each boundary, yielding
                      ~30fps with no JS dep. On error (404/409/503), we
                      update stream status so the UI reflects reachability. */}
                  <img
                    key={camera.rtsp /* force remount when URL changes */}
                    src={getCameraStreamUrl(camera.id)}
                    alt="Live stream"
                    onError={() => setStreamStatus('offline')}
                    onLoad={() => setStreamStatus('online')}
                    className="absolute inset-0 w-full h-full object-contain bg-black"
                  />

                  {/* Status overlay */}
                  <div className="feed-overlay">
                    <div className="flex items-start justify-between">
                      <span className="text-[10px] font-mono text-pln-glow">{camera.id}</span>
                      <div className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/50">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                        <span className="text-[9px] font-bold text-rose-400">LIVE</span>
                      </div>
                    </div>
                    <div className="flex items-end justify-between">
                      <span className="text-xs font-semibold text-white">{camera.name}</span>
                      <div className="flex gap-2 font-mono text-[10px] text-slate-400">
                        {camera.fps > 0 && <span className="bg-black/50 px-1.5 py-0.5 rounded">{camera.fps} FPS</span>}
                        {camera.latency_ms && <span className="bg-black/50 px-1.5 py-0.5 rounded">{camera.latency_ms} ms</span>}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* ── Camera Info strip — fills the space below the fixed-aspect video ── */}
            <div className="px-4 pb-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500 mb-1 flex items-center gap-1"><MapPin className="w-3 h-3" />Lokasi</p>
                <p className="dark:text-slate-300 text-slate-700 font-medium">{camera.location}</p>
              </div>
              <div>
                <p className="text-slate-500 mb-1 flex items-center gap-1"><Video className="w-3 h-3" />RTSP URL</p>
                <p className="dark:text-slate-300 text-slate-700 font-mono text-[11px] break-all">{camera.rtsp ?? '—'}</p>
              </div>
              <div className="col-span-2">
                <p className="text-slate-500 mb-1.5 flex items-center gap-1"><Shield className="w-3 h-3" />APD Wajib di Area Ini</p>
                <div className="flex flex-wrap gap-1.5">
                  {(camera.required_classes ?? VIOLATION_CLASSES).length === 0 ? (
                    <span className="text-slate-600 italic">Belum ada APD wajib.</span>
                  ) : (
                    (camera.required_classes ?? VIOLATION_CLASSES).map((cls) => (
                      <span key={cls} className="badge-compliant">{EQUIPMENT_LABELS_ID[cls] ?? cls}</span>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* ── Feed Pelanggaran Kamera Ini ── */}
          <div
            className="glass-card flex flex-col overflow-hidden"
            style={isWideLayout && streamHeight ? { height: streamHeight } : { height: 400 }}
          >
            <div className="section-header px-4 pt-4 pb-2 flex-shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" />
              Feed Pelanggaran Kamera Ini
            </div>
            <div className="flex-1 min-h-0 px-4 pb-4">
              <ViolationFeed cameraId={camera.id} />
            </div>
          </div>
        </div>

        {/* ── Config Panels — full width below the stream/feed row ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

            {/* ── ADMIN SECTION: Edit Camera Info ── */}
            {isAdmin() && (
              <div className="glass-card p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="section-header mb-0">
                    <Settings className="w-3.5 h-3.5 text-sky-400" />
                    Konfigurasi Kamera
                    <span className="badge-warning text-[9px] ml-1">Admin</span>
                  </div>
                  {!editMode ? (
                    <button id="edit-camera-btn" onClick={() => setEditMode(true)} className="btn-ghost text-xs">
                      Edit
                    </button>
                  ) : (
                    <button onClick={() => setEditMode(false)} className="btn-ghost text-xs text-rose-400">
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {[
                    { key: 'id', label: 'Camera ID', placeholder: 'CAM-001' },
                    { key: 'name', label: 'Nama Kamera', placeholder: 'Boiler Unit 1' },
                    { key: 'location', label: 'Area Lokasi', placeholder: 'Boiler' },
                    { key: 'rtsp', label: 'RTSP URL', placeholder: 'rtsp://...' },
                  ].map(({ key, label, placeholder }) => (
                    <div key={key}>
                      <label className="text-[10px] text-slate-500 font-medium block mb-1">{label}</label>
                      {editMode ? (
                        key === 'location' ? (
                          <select
                            id={`edit-${key}`}
                            className="input-dark cursor-pointer text-xs"
                            value={editFields[key] ?? ''}
                            onChange={e => setEditFields(f => ({ ...f, [key]: e.target.value }))}
                          >
                            {locationOptions.map(opt => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            id={`edit-${key}`}
                            className="input-dark"
                            value={editFields[key] ?? ''}
                            onChange={e => setEditFields(f => ({ ...f, [key]: e.target.value }))}
                            placeholder={placeholder}
                          />
                        )
                      ) : (
                        <p className={`text-xs px-3 py-2 rounded-lg bg-slate-800/50 border border-slate-800
                                        ${key === 'rtsp' ? 'font-mono text-sky-400 break-all' : 'text-slate-300'}`}>
                          {camera[key] ?? '—'}
                        </p>
                      )}
                    </div>
                  ))}

                  {editMode && (
                    <button
                      id="save-camera-btn"
                      onClick={handleSaveAdmin}
                      disabled={saving}
                      className="btn-primary w-full flex items-center justify-center gap-2"
                    >
                      {saving ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                    </button>
                  )}

                  {/* ── Danger Zone: Delete Camera ── */}
                  <div className={`border rounded-lg p-3 mt-2 transition-colors duration-300
                                   ${confirmDelete
                                     ? 'border-rose-500/50 bg-rose-500/8'
                                     : 'dark:border-slate-800 border-slate-200 bg-transparent'}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-1.5">
                        <Trash2 className={`w-3.5 h-3.5 ${confirmDelete ? 'text-rose-400' : 'text-slate-600'}`} />
                        <span className="text-[10px] font-semibold uppercase tracking-wider
                                         dark:text-slate-500 text-slate-500">
                          Hapus Kamera
                        </span>
                      </div>
                      {confirmDelete && (
                        <button
                          onClick={() => setConfirmDelete(false)}
                          className="text-[10px] dark:text-slate-500 text-slate-500 hover:text-slate-300
                                     underline transition-colors"
                        >
                          Batal
                        </button>
                      )}
                    </div>

                    {confirmDelete && (
                      <div className="flex items-start gap-2 mb-3">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                        <p className="text-[10px] text-amber-400 leading-relaxed">
                          Kamera <strong>{camera.name}</strong> akan dihapus permanen
                          beserta semua data konfigurasinya. Klik tombol di bawah untuk konfirmasi.
                        </p>
                      </div>
                    )}

                    <button
                      id="delete-camera-btn"
                      onClick={handleDelete}
                      disabled={deleting}
                      className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-all duration-200 active:scale-95 ${confirmDelete ? 'bg-rose-600 hover:bg-rose-500 text-white' : 'dark:bg-slate-800/50 bg-slate-100 dark:text-slate-500 text-slate-500 dark:hover:bg-rose-900/30 hover:bg-rose-50 dark:hover:text-rose-400 hover:text-rose-600 border dark:border-slate-700 border-slate-200'}`}
                    >
                      {deleting ? (
                        <><RefreshCw className="w-3.5 h-3.5 animate-spin" />Menghapus...</>
                      ) : confirmDelete ? (
                        <><Trash2 className="w-3.5 h-3.5" />Konfirmasi Hapus Kamera</>
                      ) : (
                        <><Trash2 className="w-3.5 h-3.5" />Hapus Kamera Ini</>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── MANAGER SECTION: AI Controls & APD Rules ── */}
            {isManager() && (
              <div className="glass-card p-4 space-y-3">

                {/* AI status */}
                <AiStatusControl
                  camera={camera}
                  onUpdated={async (updates) => {
                    setCamera(c => ({ ...c, ...updates }));
                    await refreshCamera();
                  }}
                />

                {/* ── Divider ── */}
                <div className="border-t dark:border-slate-800 border-slate-200" />

                {/* ── APD Rules ── */}
                <div>
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <Shield className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[11px] font-semibold dark:text-slate-200 text-slate-800">APD Wajib</span>
                  </div>
                  <p className="text-[9px] text-slate-500 mb-2">
                    Pelanggaran hanya dicatat untuk APD yang dipilih di bawah.
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 mb-3">
                    {activeRules.size === 0 && (
                      <span className="text-[10px] text-slate-600 italic">Belum ada APD wajib dipilih.</span>
                    )}
                    {VIOLATION_CLASSES.filter((cls) => activeRules.has(cls)).map((cls) => (
                      <span
                        key={cls}
                        id={`rule-chip-${cls.replace(' ', '-')}`}
                        className="flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full text-[11px] font-medium
                                   bg-emerald-500/10 border border-emerald-500/30 text-emerald-400"
                      >
                        {EQUIPMENT_LABELS_ID[cls] ?? cls}
                        <button
                          onClick={() => toggleRule(cls)}
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center
                                     hover:bg-emerald-500/20 transition-colors"
                          aria-label={`Hapus ${EQUIPMENT_LABELS_ID[cls]}`}
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}

                    {/* Add rule dropdown */}
                    {activeRules.size < VIOLATION_CLASSES.length && (
                      <div className="relative" ref={addRuleRef}>
                        <button
                          id="add-rule-btn"
                          onClick={() => setShowAddRule((o) => !o)}
                          className="flex items-center gap-0.5 pl-1.5 pr-2 py-0.5 rounded-full text-[11px] font-medium
                                     border border-dashed dark:border-slate-700 border-slate-300
                                     dark:text-slate-500 text-slate-500 hover:border-sky-500/50 hover:text-sky-400
                                     transition-colors"
                        >
                          <Plus className="w-3 h-3" /> Tambah
                        </button>
                        {showAddRule && (
                          <div className="absolute left-0 mt-1 z-10 glass-card p-1 space-y-0.5 shadow-xl animate-fade-in w-32">
                            {VIOLATION_CLASSES.filter((cls) => !activeRules.has(cls)).map((cls) => (
                              <button
                                key={cls}
                                id={`rule-add-${cls.replace(' ', '-')}`}
                                onClick={() => { toggleRule(cls); setShowAddRule(false); }}
                                className="w-full flex items-center gap-2 px-2 py-1 rounded text-[11px] text-left
                                           hover:bg-slate-700/30 dark:text-slate-300 text-slate-700 transition-colors"
                              >
                                {EQUIPMENT_LABELS_ID[cls] ?? cls}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <button
                    id="save-rules-btn"
                    onClick={handleSaveRules}
                    disabled={rulesSaving || rulesSaved}
                    className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md
                                 font-semibold text-[11px] transition-all duration-200
                                 ${rulesSaved
                                   ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-400'
                                   : 'btn-primary'}`}
                  >
                    {rulesSaving ? (
                      <RefreshCw className="w-3 h-3 animate-spin" />
                    ) : rulesSaved ? (
                      <Check className="w-3 h-3" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    {rulesSaving ? 'Menyimpan...' : rulesSaved ? 'Tersimpan!' : 'Simpan APD'}
                  </button>
                </div>

              </div>
            )}

            {/* ── MANAGER SECTION: ROI Editor ── */}
            {isManager() && <RoiEditor camera={camera} onSaved={async (roi) => {
              setCamera(c => ({ ...c, ...roi }));
              await refreshCamera();
            }} />}

            {/* Operator view — read-only summary instead of just a "no access"
                notice, so this column isn't mostly empty space for that role. */}
            {!isAdmin() && !isManager() && (
              <div className="glass-card p-4 space-y-4">
                <div className="section-header mb-0">
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  Ringkasan Kamera
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500 mb-1">Camera ID</p>
                    <p className="text-sky-400 font-mono">{camera.id}</p>
                  </div>
                  <div>
                    <p className="text-slate-500 mb-1">Status</p>
                    <span className={statusClass}>{statusLabel}</span>
                  </div>
                </div>

                <div className="flex items-start gap-2 pt-3 dark:border-slate-800 border-slate-200 border-t">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    Konfigurasi (aturan APD, ROI, info kamera) hanya dapat diubah oleh Admin atau Manager.
                  </p>
                </div>
              </div>
            )}
        </div>
      </main>
    </div>
  );
}
