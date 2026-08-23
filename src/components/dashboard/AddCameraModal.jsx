import { useState, useRef, useEffect } from 'react';
import { X, Plus, Wifi, AlertCircle, CheckCircle2, Shield, ChevronDown } from 'lucide-react';
import { addCamera } from '../../services/api';
import useCameraLocations from '../../hooks/useCameraLocations';
import { VIOLATION_CLASSES, EQUIPMENT_LABELS_ID } from '../../constants/masterClasses';

// DB codes match EN_TO_DB_CODE in api.js
const DEFAULT_APD = new Set(['no helmet', 'no wearpack', 'no boots']);

export default function AddCameraModal({ onClose, onAdded }) {
  const locationOptions = useCameraLocations();
  const [form, setForm]       = useState({ id: '', name: '', location: '', rtsp: '' });
  const [apdRules, setApdRules] = useState(new Set(DEFAULT_APD));
  const [saving, setSaving]   = useState(false);
  const [error, setError]     = useState('');
  const [done, setDone]       = useState(false);

  // Location combobox state
  const [locOpen, setLocOpen] = useState(false);
  const locRef = useRef(null);

  useEffect(() => {
    const handler = (e) => { if (locRef.current && !locRef.current.contains(e.target)) setLocOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filteredLocs = locationOptions.filter(opt =>
    !form.location || opt.label.toLowerCase().includes(form.location.toLowerCase())
  );
  const isNewLoc = form.location.trim() && !locationOptions.some(o => o.value === form.location.trim());

  const toggleApd = (cls) => setApdRules(prev => {
    const next = new Set(prev);
    if (next.has(cls)) next.delete(cls); else next.add(cls);
    return next;
  });



  const set = (key, val) => { setForm(f => ({ ...f, [key]: val })); setError(''); };

  const validate = () => {
    if (!form.name.trim())     return 'Nama kamera tidak boleh kosong.';
    if (!form.location.trim()) return 'Area / lokasi harus diisi.';
    if (form.rtsp && !form.rtsp.startsWith('rtsp://') && !form.rtsp.startsWith('http'))
      return 'RTSP URL harus dimulai dengan rtsp:// atau http.';
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const err = validate();
    if (err) { setError(err); return; }

    setSaving(true);
    try {
      const result = await addCamera({
        id:       form.id.trim() || undefined,
        name:     form.name.trim(),
        location: form.location.trim(),
        rtsp:     form.rtsp.trim() || undefined,
        apd_wajib: [...apdRules],
      });
      if (!result) {
        setError('Gagal menambah kamera. Backend menolak atau tidak merespons.');
        setSaving(false);
        return;
      }
      setDone(true);
      setTimeout(() => {
        onAdded(result);
        onClose();
      }, 900);
    } catch (ex) {
      setError('Gagal menambah kamera. Coba lagi.');
      setSaving(false);
    }
  };

  return (
    /* Backdrop */
    <div
      id="add-camera-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="glass-card w-full max-w-md animate-fade-in"
        style={{ boxShadow: '0 25px 60px rgba(0,163,224,0.15), 0 10px 30px rgba(0,0,0,0.5)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-4
                         dark:border-slate-800 border-slate-200 border-b">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30
                             flex items-center justify-center">
              <Plus className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-bold dark:text-slate-100 text-slate-800">Tambah Kamera</h2>
              <p className="text-[10px] dark:text-slate-500 text-slate-500">Daftarkan kamera CCTV baru ke sistem</p>
            </div>
          </div>
          <button
            id="close-modal-btn"
            onClick={onClose}
            className="btn-ghost p-1.5 -mr-1"
            aria-label="Tutup modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">

          {/* Camera ID (optional) */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              Camera ID
              <span className="ml-1 normal-case font-normal dark:text-slate-400 text-slate-500">(opsional — akan di-generate otomatis)</span>
            </label>
            <input
              id="new-cam-id"
              className="input-field font-mono"
              value={form.id}
              onChange={e => set('id', e.target.value.toUpperCase())}
              placeholder="CAM-007"
              maxLength={10}
            />
          </div>

          {/* Camera Name */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              Nama Kamera <span className="text-rose-500">*</span>
            </label>
            <input
              id="new-cam-name"
              className="input-field"
              value={form.name}
              onChange={e => set('name', e.target.value)}
              placeholder="Boiler Unit 3"
              required
            />
          </div>

          {/* Location — custom combobox */}
          <div ref={locRef} className="relative">
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              Area / Lokasi <span className="text-rose-500">*</span>
            </label>
            <div className="relative">
              <input
                id="new-cam-location"
                className="input-field pr-8"
                value={form.location}
                onChange={e => { set('location', e.target.value); setLocOpen(true); }}
                onFocus={() => setLocOpen(true)}
                placeholder="Pilih atau ketik lokasi baru"
                autoComplete="off"
                required
              />
              <button
                type="button"
                onClick={() => setLocOpen(!locOpen)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
                tabIndex={-1}
              >
                <ChevronDown className={`w-4 h-4 transition-transform ${locOpen ? 'rotate-180' : ''}`} />
              </button>
            </div>

            {locOpen && (filteredLocs.length > 0 || isNewLoc) && (
              <div className="absolute z-50 mt-1 w-full rounded-lg border dark:border-slate-700 border-slate-200
                              dark:bg-slate-900 bg-white shadow-xl max-h-40 overflow-y-auto">
                {filteredLocs.map(opt => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => { set('location', opt.value); setLocOpen(false); }}
                    className={`w-full text-left px-3 py-2 text-xs transition-colors
                      ${form.location === opt.value
                        ? 'bg-sky-500/15 text-sky-400 font-semibold'
                        : 'dark:text-slate-300 text-slate-700 dark:hover:bg-slate-800 hover:bg-slate-100'
                      }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {isNewLoc && (
                  <button
                    type="button"
                    onClick={() => setLocOpen(false)}
                    className="w-full text-left px-3 py-2 text-xs text-emerald-400 dark:hover:bg-slate-800 hover:bg-slate-100
                               border-t dark:border-slate-800 border-slate-200 flex items-center gap-1.5"
                  >
                    <Plus className="w-3 h-3" />
                    Buat lokasi baru: <span className="font-semibold">"{form.location.trim()}"</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* APD Wajib */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              <Shield className="w-3 h-3 inline mr-1 text-amber-400" />
              APD Wajib di Area Ini
            </label>
            <div className="flex flex-wrap gap-1.5">
              {VIOLATION_CLASSES.map((cls) => {
                const selected = apdRules.has(cls);
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => toggleApd(cls)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all duration-150 ${
                      selected
                        ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
                        : 'dark:bg-slate-800/50 bg-slate-100 dark:border-slate-700 border-slate-300 dark:text-slate-500 text-slate-500 hover:border-slate-500'
                    }`}
                  >
                    {EQUIPMENT_LABELS_ID[cls] ?? cls}
                  </button>
                );
              })}
            </div>
            <p className="text-[9px] text-slate-600 mt-1">
              {apdRules.size === 0 ? 'Tidak ada APD wajib dipilih.' : `${apdRules.size} APD wajib dipilih`}
            </p>
          </div>

          {/* RTSP URL */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              <Wifi className="w-3 h-3 inline mr-1 text-sky-400" />
              RTSP / Stream URL
              <span className="ml-1 normal-case font-normal dark:text-slate-400 text-slate-500">(opsional)</span>
            </label>
            <input
              id="new-cam-rtsp"
              className="input-field font-mono text-xs"
              value={form.rtsp}
              onChange={e => set('rtsp', e.target.value)}
              placeholder="rtsp://camera-host:554/stream1"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg
                             bg-rose-500/10 border border-rose-500/30">
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
              <span className="text-xs text-rose-400">{error}</span>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost flex-1 py-2 text-sm"
            >
              Batal
            </button>
            <button
              id="confirm-add-camera-btn"
              type="submit"
              disabled={saving || done}
              className={`flex-1 py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-2
                          transition-all duration-200 active:scale-95
                          ${done
                            ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
                            : 'btn-primary'}`}
            >
              {done ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Berhasil!
                </>
              ) : saving ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Menyimpan...
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  Tambah Kamera
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
