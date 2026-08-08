import { useState, useCallback, useRef, useEffect } from 'react';
import { Plus, MapPin } from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import CameraWall from '../components/dashboard/CameraWall';
import ViolationFeed from '../components/dashboard/ViolationFeed';
import AnalyticsChart from '../components/dashboard/AnalyticsChart';
import CameraRecapTable from '../components/dashboard/CameraRecapTable';
import AddCameraModal from '../components/dashboard/AddCameraModal';
import MultiSelect from '../components/dashboard/MultiSelect';
import useCameraLocations from '../hooks/useCameraLocations';
import { useAuth } from '../context/AuthContext';

export default function Dashboard() {
  const { isAdmin } = useAuth();
  const [showAddModal, setShowAddModal]   = useState(false);
  // Bump this counter to force CameraWall to re-fetch after add/delete
  const [wallKey, setWallKey]             = useState(0);
  const refreshWall = useCallback(() => setWallKey(k => k + 1), []);
  // Shared between the camera wall and the violation feed — one filter drives both,
  // so they never show different areas at the same time.
  const [selectedLocations, setSelectedLocations] = useState(new Set());
  const locationOptions = useCameraLocations();

  // Feed height follows the wall's rendered height. Nested CSS grid/flex
  // "stretch" chains turned out not to resolve reliably here in practice,
  // so measure the wall directly instead of relying on the cascade to do it.
  const wallColRef = useRef(null);
  const [wallHeight, setWallHeight] = useState(null);
  const [isWideLayout, setIsWideLayout] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1280px)');
    const update = () => setIsWideLayout(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const el = wallColRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) setWallHeight(entry.contentRect.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="flex flex-col min-h-screen">
      <TopHeader />

      <main className="flex flex-col gap-3 p-3 pb-6">

        {/* ════ ROW 1: Live Operational Stage ════ */}
        <section id="row-live-stage" aria-label="Live Operational Stage">
          <div className="flex flex-col xl:flex-row gap-3">

            {/* Camera Wall */}
            <div className="flex-1 min-w-0 flex flex-col">
              <div className="section-header flex-wrap">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse flex-shrink-0" />
                Live Camera Wall
                <span className="normal-case font-normal tracking-normal dark:text-slate-600 text-slate-400">
                  Klik kamera untuk detail
                </span>
                <div className="ml-auto flex items-center gap-2">
                  <MultiSelect
                    options={locationOptions}
                    selected={selectedLocations}
                    onChange={setSelectedLocations}
                    icon={MapPin}
                    label="Lokasi"
                    allLabel="Semua Lokasi"
                    align="right"
                  />
                  {/* Add Camera button — Admin only */}
                  {isAdmin() && (
                    <button
                      id="add-camera-btn"
                      onClick={() => setShowAddModal(true)}
                      className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold
                                 bg-sky-500/10 border border-sky-500/30 text-sky-400
                                 hover:bg-sky-500/20 hover:border-sky-500/50
                                 transition-all duration-200 active:scale-95"
                      title="Tambah kamera baru (Admin)"
                    >
                      <Plus className="w-3 h-3" />
                      Kamera
                    </button>
                  )}
                </div>
              </div>
              <div ref={wallColRef}>
                <CameraWall key={wallKey} locations={selectedLocations} />
              </div>
            </div>

            {/* Violation Feed — height is measured off the wall column above,
                not left to the CSS cascade, since nested grid/flex "stretch"
                wasn't resolving reliably across the wall's dynamic content. */}
            <div className="xl:w-[300px] 2xl:w-[380px] xl:flex-shrink-0 flex flex-col">
              <div className="section-header">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" />
                Feed Realtime
              </div>
              <div
                className="h-[300px]"
                style={isWideLayout && wallHeight ? { height: wallHeight } : undefined}
              >
                <ViolationFeed locations={selectedLocations} />
              </div>
            </div>
          </div>
        </section>

        {/* ════ ROW 2: Analytics & Audit Stage ════ */}
        <section id="row-analytics-stage" aria-label="Analytics and Audit Stage">
          <div className="flex flex-col xl:flex-row gap-3">

            <div className="flex-1 min-w-0 flex flex-col" style={{ minHeight: '320px' }}>
              <div className="section-header">Statistik Pelanggaran</div>
              <div className="flex-1" style={{ minHeight: '280px' }}>
                <AnalyticsChart />
              </div>
            </div>

            <div className="xl:w-[320px] xl:flex-shrink-0 flex flex-col" style={{ minHeight: '320px' }}>
              <div className="section-header">Rekap per Kamera</div>
              <div className="flex-1" style={{ minHeight: '280px' }}>
                <CameraRecapTable />
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── Add Camera Modal ── */}
      {showAddModal && (
        <AddCameraModal
          onClose={() => setShowAddModal(false)}
          onAdded={() => refreshWall()}
        />
      )}
    </div>
  );
}
