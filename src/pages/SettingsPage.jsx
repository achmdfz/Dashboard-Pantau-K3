import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Settings, Camera, MapPin, Plus, Trash2, Edit2, Check, X, Shield, RefreshCw, AlertTriangle, ExternalLink, ChevronLeft
} from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import AddCameraModal from '../components/dashboard/AddCameraModal';
import { useAuth } from '../context/AuthContext';
import { getCameras, updateCamera, updateCameraRules, deleteCamera } from '../services/api';
import { getMasterLocations, addMasterLocation, updateMasterLocation, deleteMasterLocation } from '../utils/locationStorage';
import { VIOLATION_CLASSES, EQUIPMENT_LABELS_ID } from '../constants/masterClasses';

export default function SettingsPage() {
  const { isAdmin } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('cameras'); // 'cameras' | 'locations'

  // Camera Management State
  const [cameras, setCameras] = useState([]);
  const [loadingCams, setLoadingCams] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);

  // Quick edit camera state
  const [editingCamId, setEditingCamId] = useState(null);
  const [editCamForm, setEditCamForm] = useState({});
  const [camSaving, setCamSaving] = useState(false);

  // APD Rules edit per camera
  const [rulesEditCamId, setRulesEditCamId] = useState(null);
  const [activeRules, setActiveRules] = useState(new Set());
  const [rulesSaving, setRulesSaving] = useState(false);

  // Delete camera state
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  // Location Management State
  const [locations, setLocations] = useState([]);
  const [newLocName, setNewLocName] = useState('');
  const [editingLocName, setEditingLocName] = useState(null);
  const [editingLocVal, setEditingLocVal] = useState('');

  const loadData = async () => {
    setLoadingCams(true);
    const data = await getCameras();
    setCameras(data ?? []);
    setLoadingCams(false);

    // Mirror useCameraLocations logic: derive locations from real cameras when
    // available so the Locations tab doesn't show mock defaults alongside real data.
    const camLocs = (data ?? []).map((c) => c.location).filter(Boolean);
    if (camLocs.length > 0) {
      setLocations([...new Set(camLocs)].sort());
    } else {
      setLocations(getMasterLocations());
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Redirect if not admin
  if (!isAdmin()) {
    return (
      <div className="flex flex-col min-h-screen">
        <TopHeader />
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="glass-card p-6 max-w-md text-center space-y-4">
            <AlertTriangle className="w-12 h-12 text-amber-400 mx-auto" />
            <h2 className="text-base font-bold text-slate-100">Akses Dibatasi</h2>
            <p className="text-xs text-slate-400">
              Halaman Pengaturan & Konfigurasi hanya dapat diakses oleh akun dengan peran <strong>Admin</strong>.
            </p>
            <button onClick={() => navigate('/')} className="btn-primary w-full">
              Kembali ke Dashboard
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Camera Actions
  const startEditCam = (cam) => {
    setEditingCamId(cam.id);
    setEditCamForm({ name: cam.name, location: cam.location, rtsp: cam.rtsp || '' });
  };

  const handleSaveCam = async (id) => {
    setCamSaving(true);
    await updateCamera(id, editCamForm);
    setCamSaving(false);
    setEditingCamId(null);
    loadData();
  };

  const startEditRules = (cam) => {
    setRulesEditCamId(cam.id);
    setActiveRules(new Set(cam.required_classes ?? VIOLATION_CLASSES));
  };

  const toggleRuleClass = (cls) => {
    setActiveRules(prev => {
      const next = new Set(prev);
      if (next.has(cls)) next.delete(cls);
      else next.add(cls);
      return next;
    });
  };

  const handleSaveRules = async (id) => {
    setRulesSaving(true);
    await updateCameraRules(id, [...activeRules]);
    setRulesSaving(false);
    setRulesEditCamId(null);
    loadData();
  };

  const handleDeleteCamera = async (id) => {
    setDeletingId(id);
    await deleteCamera(id);
    setDeletingId(null);
    setDeleteTargetId(null);
    loadData();
  };

  // Location Actions
  const handleAddLocation = (e) => {
    e.preventDefault();
    if (!newLocName.trim()) return;
    const updated = addMasterLocation(newLocName);
    setLocations(updated);
    setNewLocName('');
  };

  const handleSaveLocation = (oldLoc) => {
    if (!editingLocVal.trim()) return;
    const updated = updateMasterLocation(oldLoc, editingLocVal);
    setLocations(updated);
    setEditingLocName(null);
  };

  const handleDeleteLocation = (targetLoc) => {
    const updated = deleteMasterLocation(targetLoc);
    setLocations(updated);
  };

  return (
    <div className="flex flex-col min-h-screen">
      <TopHeader />

      <main className="flex-1 p-4 max-w-7xl mx-auto w-full space-y-4 animate-fade-in">
        {/* Header Title */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/')} className="btn-ghost p-2 -ml-2">
              <ChevronLeft className="w-5 h-5 text-slate-400" />
            </button>
            <div className="w-9 h-9 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center">
              <Settings className="w-5 h-5 text-sky-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold dark:text-slate-100 text-slate-900">Pengaturan Sistem (Admin)</h1>
              <p className="text-xs text-slate-500">Konfigurasi bulk kamera, area lokasi, dan aturan APD</p>
            </div>
          </div>
          {activeTab === 'cameras' && (
            <button
              id="admin-add-camera-btn"
              onClick={() => setShowAddModal(true)}
              className="btn-primary flex items-center gap-2 text-xs"
            >
              <Plus className="w-4 h-4" />
              Tambah Kamera Baru
            </button>
          )}
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b dark:border-slate-800 border-slate-200">
          <button
            onClick={() => setActiveTab('cameras')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'cameras'
                ? 'border-sky-400 text-sky-400 bg-sky-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Camera className="w-4 h-4" />
            Manajemen & Quick Config Kamera ({cameras.length})
          </button>
          <button
            onClick={() => setActiveTab('locations')}
            className={`flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'locations'
                ? 'border-sky-400 text-sky-400 bg-sky-500/5'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <MapPin className="w-4 h-4" />
            Manajemen Area / Lokasi ({locations.length})
          </button>
        </div>

        {/* TAB 1: MANAJEMEN KAMERA */}
        {activeTab === 'cameras' && (
          <div className="glass-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b dark:border-slate-800 border-slate-200 text-[10px] uppercase font-semibold text-slate-400">
                    <th className="px-4 py-3">ID / Nama Kamera</th>
                    <th className="px-4 py-3">Area Lokasi</th>
                    <th className="px-4 py-3">RTSP Stream URL</th>
                    <th className="px-4 py-3">Aturan APD Wajib</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y dark:divide-slate-800/50 divide-slate-200">
                  {loadingCams ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-sky-400" />
                        Memuat daftar kamera...
                      </td>
                    </tr>
                  ) : cameras.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        Belum ada kamera terdaftar.
                      </td>
                    </tr>
                  ) : (
                    cameras.map((cam) => {
                      const isEditingThisCam = editingCamId === cam.id;
                      const isEditingRulesThisCam = rulesEditCamId === cam.id;
                      const isDeletingThisCam = deleteTargetId === cam.id;

                      return (
                        <tr key={cam.id} className="dark:hover:bg-slate-800/30 hover:bg-slate-50/50 text-xs">
                          {/* ID & Name */}
                          <td className="px-4 py-3">
                            {isEditingThisCam ? (
                              <input
                                className="input-dark text-xs py-1"
                                value={editCamForm.name}
                                onChange={e => setEditCamForm(f => ({ ...f, name: e.target.value }))}
                              />
                            ) : (
                              <div>
                                <Link to={`/camera/${cam.id}`} className="font-semibold text-slate-100 hover:text-sky-400 flex items-center gap-1">
                                  {cam.name}
                                  <ExternalLink className="w-3 h-3 text-slate-500" />
                                </Link>
                                <span className="text-[10px] font-mono text-sky-400">{cam.id}</span>
                              </div>
                            )}
                          </td>

                          {/* Location */}
                          <td className="px-4 py-3">
                            {isEditingThisCam ? (
                              <select
                                className="input-dark text-xs py-1"
                                value={editCamForm.location}
                                onChange={e => setEditCamForm(f => ({ ...f, location: e.target.value }))}
                              >
                                {locations.map(loc => (
                                  <option key={loc} value={loc}>{loc}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="dark:bg-slate-800 bg-slate-100 text-slate-300 px-2 py-1 rounded text-[11px]">
                                {cam.location}
                              </span>
                            )}
                          </td>

                          {/* RTSP */}
                          <td className="px-4 py-3 font-mono text-[11px]">
                            {isEditingThisCam ? (
                              <input
                                className="input-dark font-mono text-xs py-1"
                                value={editCamForm.rtsp}
                                onChange={e => setEditCamForm(f => ({ ...f, rtsp: e.target.value }))}
                              />
                            ) : (
                              <span className="text-slate-400 max-w-[200px] truncate block" title={cam.rtsp}>
                                {cam.rtsp || '—'}
                              </span>
                            )}
                          </td>

                          {/* APD Rules */}
                          <td className="px-4 py-3">
                            {isEditingRulesThisCam ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap gap-1">
                                  {VIOLATION_CLASSES.map((cls) => {
                                    const selected = activeRules.has(cls);
                                    return (
                                      <button
                                        key={cls}
                                        type="button"
                                        onClick={() => toggleRuleClass(cls)}
                                        className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                                          selected
                                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                                            : 'bg-slate-800 border-slate-700 text-slate-500'
                                        }`}
                                      >
                                        {EQUIPMENT_LABELS_ID[cls] ?? cls}
                                      </button>
                                    );
                                  })}
                                </div>
                                <div className="flex gap-1">
                                  <button
                                    onClick={() => handleSaveRules(cam.id)}
                                    disabled={rulesSaving}
                                    className="btn-primary text-[10px] px-2 py-0.5 flex items-center gap-1"
                                  >
                                    {rulesSaving ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />} Simpan
                                  </button>
                                  <button onClick={() => setRulesEditCamId(null)} className="btn-ghost text-[10px] px-2 py-0.5">
                                    Batal
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1">
                                {(cam.required_classes ?? VIOLATION_CLASSES).map((cls) => (
                                  <span key={cls} className="badge-compliant text-[9px] px-1.5 py-0.5">
                                    {EQUIPMENT_LABELS_ID[cls] ?? cls}
                                  </span>
                                ))}
                                <button
                                  onClick={() => startEditRules(cam)}
                                  className="text-[10px] text-sky-400 hover:underline ml-1"
                                >
                                  Edit Rules
                                </button>
                              </div>
                            )}
                          </td>

                          {/* Actions */}
                          <td className="px-4 py-3 text-right">
                            {isEditingThisCam ? (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => handleSaveCam(cam.id)}
                                  disabled={camSaving}
                                  className="btn-primary p-1.5"
                                  title="Simpan"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button onClick={() => setEditingCamId(null)} className="btn-ghost p-1.5" title="Batal">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : isDeletingThisCam ? (
                              <div className="flex items-center justify-end gap-1">
                                <span className="text-[10px] text-rose-400 font-semibold mr-1">Hapus?</span>
                                <button
                                  onClick={() => handleDeleteCamera(cam.id)}
                                  disabled={deletingId === cam.id}
                                  className="btn-primary bg-rose-600 hover:bg-rose-500 p-1.5"
                                  title="Konfirmasi Hapus"
                                >
                                  {deletingId === cam.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                                </button>
                                <button onClick={() => setDeleteTargetId(null)} className="btn-ghost p-1.5" title="Batal">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-end gap-1">
                                <button
                                  onClick={() => startEditCam(cam)}
                                  className="btn-ghost p-1.5 text-slate-400 hover:text-sky-400"
                                  title="Edit Info Kamera"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setDeleteTargetId(cam.id)}
                                  className="btn-ghost p-1.5 text-slate-400 hover:text-rose-400"
                                  title="Hapus Kamera"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: MANAJEMEN LOKASI */}
        {activeTab === 'locations' && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Form Add Location */}
            <div className="glass-card p-4 h-fit">
              <div className="section-header mb-3">
                <Plus className="w-4 h-4 text-sky-400" />
                Tambah Area / Lokasi Baru
              </div>
              <form onSubmit={handleAddLocation} className="space-y-3">
                <div>
                  <label className="text-[10px] text-slate-500 font-semibold uppercase block mb-1">Nama Area Lokasi</label>
                  <input
                    className="input-dark w-full"
                    placeholder="Contoh: Area Boiler Unit 3"
                    value={newLocName}
                    onChange={e => setNewLocName(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn-primary w-full flex items-center justify-center gap-2">
                  <Plus className="w-4 h-4" />
                  Tambah Lokasi
                </button>
              </form>
            </div>

            {/* List Master Locations */}
            <div className="glass-card p-4 md:col-span-2">
              <div className="section-header mb-3">
                <MapPin className="w-4 h-4 text-amber-400" />
                Daftar Master Area / Lokasi
              </div>
              <div className="divide-y dark:divide-slate-800 divide-slate-200">
                {locations.map((loc) => {
                  const assignedCount = cameras.filter(c => c.location === loc).length;
                  const isEditing = editingLocName === loc;

                  return (
                    <div key={loc} className="py-3 flex items-center justify-between gap-3">
                      {isEditing ? (
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            className="input-dark flex-1 text-xs py-1"
                            value={editingLocVal}
                            onChange={e => setEditingLocVal(e.target.value)}
                          />
                          <button onClick={() => handleSaveLocation(loc)} className="btn-primary p-1.5">
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button onClick={() => setEditingLocName(null)} className="btn-ghost p-1.5">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div>
                            <p className="text-sm font-semibold text-slate-200">{loc}</p>
                            <p className="text-[10px] text-slate-500">
                              {assignedCount} kamera terpasang di area ini
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => { setEditingLocName(loc); setEditingLocVal(loc); }}
                              className="btn-ghost p-1.5 text-slate-400 hover:text-sky-400"
                              title="Edit Nama Area"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => handleDeleteLocation(loc)}
                              className="btn-ghost p-1.5 text-slate-400 hover:text-rose-400"
                              title="Hapus Area"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Add Camera Modal */}
      {showAddModal && (
        <AddCameraModal
          onClose={() => setShowAddModal(false)}
          onAdded={() => loadData()}
        />
      )}
    </div>
  );
}
