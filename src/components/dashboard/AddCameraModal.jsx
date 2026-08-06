import { useState } from 'react';
import { X, Plus, Wifi, AlertCircle, CheckCircle2 } from 'lucide-react';
import { addCamera } from '../../services/api';
import { CAMERA_LOCATIONS } from '../../constants/masterClasses';

const LOCATION_OPTIONS = CAMERA_LOCATIONS.filter(l => l !== 'Semua');

const EMPTY_FORM = { id: '', name: '', location: 'Boiler', rtsp: '' };

export default function AddCameraModal({ onClose, onAdded }) {
  const [form, setForm]     = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError]   = useState('');
  const [done, setDone]     = useState(false);

  const set = (key, val) => { setForm(f => ({ ...f, [key]: val })); setError(''); };

  const validate = () => {
    if (!form.name.trim())     return 'Nama kamera tidak boleh kosong.';
    if (!form.location.trim()) return 'Area / lokasi harus dipilih.';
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
        location: form.location,
        rtsp:     form.rtsp.trim() || undefined,
      });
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
              <span className="ml-1 normal-case font-normal dark:text-slate-600 text-slate-400">(opsional — akan di-generate otomatis)</span>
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

          {/* Location */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              Area / Lokasi <span className="text-rose-500">*</span>
            </label>
            <select
              id="new-cam-location"
              className="input-field cursor-pointer"
              value={form.location}
              onChange={e => set('location', e.target.value)}
            >
              {LOCATION_OPTIONS.map(loc => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>
          </div>

          {/* RTSP URL */}
          <div>
            <label className="text-[10px] font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 block mb-1.5">
              <Wifi className="w-3 h-3 inline mr-1 text-sky-400" />
              RTSP / Stream URL
              <span className="ml-1 normal-case font-normal dark:text-slate-600 text-slate-400">(opsional)</span>
            </label>
            <input
              id="new-cam-rtsp"
              className="input-field font-mono text-xs"
              value={form.rtsp}
              onChange={e => set('rtsp', e.target.value)}
              placeholder="rtsp://192.168.2.106:554/stream1"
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
