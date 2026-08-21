import { useState, useEffect, useMemo } from 'react';
import { FileText, Download, Filter, Search, ChevronLeft, ChevronRight, Eye, Calendar, MapPin, Shield } from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import ViolationDetailModal from '../components/dashboard/ViolationDetailModal';
import MultiSelect from '../components/dashboard/MultiSelect';
import useCameraLocations from '../hooks/useCameraLocations';
import { getRecentViolations, exportToCsv } from '../services/api';
import { CLASS_LABELS_ID, VIOLATION_CLASSES } from '../constants/masterClasses';

const PAGE_SIZE = 15;
// How many recent rows to pull as the working pool for client-side filtering —
// location/class multi-select and the date range all apply on top of this in
// memory, since the real backend only supports single-value area/jenis filters.
const POOL_SIZE = 500;

const CLASS_OPTIONS = VIOLATION_CLASSES.map((cls) => ({ value: cls, label: CLASS_LABELS_ID[cls] ?? cls }));

export default function ReportsPage() {
  const [pool, setPool] = useState([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedViolation, setSelectedViolation] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterClasses, setFilterClasses] = useState(new Set());
  const [filterLocations, setFilterLocations] = useState(new Set());
  const locationOptions = useCameraLocations();

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    getRecentViolations(POOL_SIZE).then((data) => {
      if (!mounted) return;
      setPool(data ?? []);
      setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  // All filtering + search happens client-side over the fetched pool —
  // resets back to page 1 whenever a filter actually changes the result set.
  const filtered = useMemo(() => {
    let rows = pool;
    if (filterLocations.size > 0) rows = rows.filter(v => filterLocations.has(v.location));
    if (filterClasses.size > 0) rows = rows.filter(v => v.missing_apd.some(c => filterClasses.has(c)));
    if (dateFrom) rows = rows.filter(v => new Date(v.timestamp) >= new Date(dateFrom));
    if (dateTo) rows = rows.filter(v => new Date(v.timestamp) <= new Date(`${dateTo}T23:59:59`));
    if (search) {
      const q = search.toLowerCase();
      rows = rows.filter(v =>
        v.camera_name.toLowerCase().includes(q) ||
        v.location.toLowerCase().includes(q) ||
        v.missing_apd.some(a => a.toLowerCase().includes(q))
      );
    }
    return rows;
  }, [pool, filterLocations, filterClasses, dateFrom, dateTo, search]);

  useEffect(() => { setPage(1); }, [filterLocations, filterClasses, dateFrom, dateTo, search]);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const displayed = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const handleExport = () => exportToCsv(filtered);

  return (
    <div className="flex flex-col min-h-screen">
      <TopHeader />
      <main className="flex-1 p-4 max-w-7xl mx-auto w-full space-y-4 animate-fade-in">

        {/* ── Page Header ── */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30
                             flex items-center justify-center">
              <FileText className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h1 className="text-lg font-bold dark:text-slate-100 text-slate-900">Laporan & Audit APD</h1>
              <p className="text-xs text-slate-500">Riwayat pelanggaran kelengkapan APD terdeteksi</p>
            </div>
          </div>
          <button
            id="export-csv-btn"
            onClick={handleExport}
            className="btn-primary flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        {/* ── Filters ── */}
        <div className="glass-card p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Filter className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-xs font-semibold dark:text-slate-300 text-slate-700">Filter Laporan</span>
            </div>
            {(search || filterClasses.size > 0 || filterLocations.size > 0 || dateFrom || dateTo) && (
              <button
                onClick={() => {
                  setSearch('');
                  setFilterClasses(new Set());
                  setFilterLocations(new Set());
                  setDateFrom('');
                  setDateTo('');
                }}
                className="text-[10px] text-rose-400 hover:underline"
              >
                Reset Filter
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {/* Search */}
            <div className="relative col-span-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                id="search-filter"
                className="input-dark !pl-8 text-xs w-full"
                placeholder="Cari kamera / area..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            {/* APD Class — multi-select */}
            <MultiSelect
              options={CLASS_OPTIONS}
              selected={filterClasses}
              onChange={setFilterClasses}
              icon={Shield}
              label="APD"
              allLabel="Semua Jenis APD"
              triggerClassName="w-full justify-between text-xs"
            />

            {/* Location — multi-select */}
            <MultiSelect
              options={locationOptions}
              selected={filterLocations}
              onChange={setFilterLocations}
              icon={MapPin}
              label="Lokasi"
              allLabel="Semua Lokasi"
              triggerClassName="w-full justify-between text-xs"
            />

            {/* Date From */}
            <div className="relative col-span-1">
              <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
              <input
                id="date-from"
                type="date"
                className="input-dark !pl-8 text-xs w-full font-sans"
                value={dateFrom}
                onChange={e => setDateFrom(e.target.value)}
                title="Dari Tanggal"
              />
            </div>

            {/* Date To */}
            <div className="relative col-span-1">
              <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
              <input
                id="date-to"
                type="date"
                className="input-dark !pl-8 text-xs w-full font-sans"
                value={dateTo}
                onChange={e => setDateTo(e.target.value)}
                title="Sampai Tanggal"
              />
            </div>
          </div>
        </div>

        {/* ── Table ── */}
        <div className="glass-card overflow-hidden">
          {/* Table Header */}
          <div className="grid grid-cols-[auto_1fr_1fr_1fr_auto_auto] gap-4 px-4 py-3
                           dark:border-slate-800 border-slate-200 border-b text-[10px] font-semibold uppercase
                           tracking-wider dark:text-slate-600 text-slate-400">
            <span>#</span>
            <span>Waktu</span>
            <span>Kamera</span>
            <span>APD Hilang</span>
            <span>Conf.</span>
            <span>Detail</span>
          </div>

          {/* Rows */}
          <div className="divide-y dark:divide-slate-800/50 divide-slate-200/70">
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-12 mx-4 my-2 rounded-lg dark:bg-slate-800/30 bg-slate-200/40 animate-pulse" />
              ))
            ) : displayed.length === 0 ? (
              <div className="py-16 text-center text-slate-500 text-sm">
                Tidak ada data pelanggaran ditemukan.
              </div>
            ) : (
              displayed.map((v, idx) => (
                <div
                  key={v.id}
                  id={`report-row-${v.id}`}
                  className="grid grid-cols-[auto_1fr_1fr_1fr_auto_auto] gap-4 px-4 py-3
                              items-center dark:hover:bg-slate-800/30 hover:bg-slate-100/70 transition-colors"
                >
                  {/* Row number */}
                  <span className="text-[10px] dark:text-slate-600 text-slate-400 font-mono w-6">
                    {(page - 1) * PAGE_SIZE + idx + 1}
                  </span>

                  {/* Timestamp */}
                  <div>
                    <p className="text-xs dark:text-slate-300 text-slate-700 font-mono">
                      {new Date(v.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </p>
                    <p className="text-[10px] dark:text-slate-600 text-slate-400">
                      {new Date(v.timestamp).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' })}
                    </p>
                  </div>

                  {/* Camera */}
                  <div>
                    <p className="text-xs dark:text-slate-200 text-slate-800 font-medium">{v.camera_name}</p>
                    <p className="text-[10px] text-sky-400 font-mono">{v.camera_id}</p>
                  </div>

                  {/* Missing APD */}
                  <div className="flex flex-wrap gap-1">
                    {[...new Set(v.missing_apd)].map((cls) => (
                      <span key={cls} className="badge-violation text-[9px] px-1.5 py-0.5">
                        {CLASS_LABELS_ID[cls] ?? cls}
                      </span>
                    ))}
                  </div>

                  {/* Confidence */}
                  <span className={`text-xs font-mono font-semibold
                                    ${v.confidence == null ? 'text-slate-400' : v.confidence >= 0.9 ? 'text-rose-500 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {v.confidence == null ? '—' : `${Math.round(v.confidence * 100)}%`}
                  </span>

                  {/* Detail button */}
                  <button
                    id={`detail-btn-${v.id}`}
                    onClick={() => setSelectedViolation(v)}
                    className="btn-ghost p-1.5 flex items-center gap-1 text-xs"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* ── Pagination ── */}
          <div className="flex items-center justify-between px-4 py-3 dark:border-slate-800 border-slate-200 border-t">
            <span className="text-xs text-slate-500">
              {total} total · Halaman {page} dari {totalPages || 1}
            </span>
            <div className="flex items-center gap-1">
              <button
                id="prev-page-btn"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="btn-ghost p-1.5 disabled:opacity-30"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                const pg = i + 1;
                return (
                  <button
                    key={pg}
                    onClick={() => setPage(pg)}
                    className={`w-7 h-7 rounded text-xs font-medium transition-colors
                                 ${page === pg ? 'bg-sky-500 text-white' : 'btn-ghost'}`}
                  >
                    {pg}
                  </button>
                );
              })}
              <button
                id="next-page-btn"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="btn-ghost p-1.5 disabled:opacity-30"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </main>

      {/* Snapshot Modal */}
      {selectedViolation && (
        <ViolationDetailModal
          violation={selectedViolation}
          onClose={() => setSelectedViolation(null)}
        />
      )}
    </div>
  );
}
