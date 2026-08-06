import { useState, useCallback } from 'react';
import { Plus } from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import CameraWall from '../components/dashboard/CameraWall';
import ViolationFeed from '../components/dashboard/ViolationFeed';
import AnalyticsChart from '../components/dashboard/AnalyticsChart';
import CameraRecapTable from '../components/dashboard/CameraRecapTable';
import AddCameraModal from '../components/dashboard/AddCameraModal';
import { useAuth } from '../context/AuthContext';

export default function Dashboard() {
  const { isAdmin } = useAuth();
  const [showAddModal, setShowAddModal]   = useState(false);
  // Bump this counter to force CameraWall to re-fetch after add/delete
  const [wallKey, setWallKey]             = useState(0);
  const refreshWall = useCallback(() => setWallKey(k => k + 1), []);

  return (
    <div className="flex flex-col min-h-screen">
      <TopHeader />

      <main className="flex flex-col gap-3 p-3 pb-6">

        {/* ════ ROW 1: Live Operational Stage ════ */}
        <section id="row-live-stage" aria-label="Live Operational Stage">
          {/* items-start: without it, flex's default stretch forces the camera
              wall's wrapper to match the feed's fixed height, leaving blank
              space below the grid whenever the wall's own rows are shorter
              (e.g. wide viewports where all cameras fit in one row). */}
          <div className="flex flex-col xl:flex-row xl:items-start gap-3">

            {/* Camera Wall */}
            <div className="flex-1 min-w-0">
              <div className="section-header">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse flex-shrink-0" />
                Live Camera Wall
                <span className="ml-auto normal-case font-normal tracking-normal dark:text-slate-600 text-slate-400">
                  Klik kamera untuk detail
                </span>
                {/* Add Camera button — Admin only */}
                {isAdmin() && (
                  <button
                    id="add-camera-btn"
                    onClick={() => setShowAddModal(true)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold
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
              <CameraWall key={wallKey} />
            </div>

            {/* Violation Feed */}
            <div className="xl:w-[260px] xl:flex-shrink-0 flex flex-col">
              <div className="section-header">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-400 flex-shrink-0" />
                Feed Realtime
              </div>
              <div className="xl:h-[380px] h-[300px]">
                <ViolationFeed />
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
