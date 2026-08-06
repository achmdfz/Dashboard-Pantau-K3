import { useState, useEffect, useCallback } from 'react';
import { FileText, Download, Filter, Search, ChevronLeft, ChevronRight, Eye, Calendar } from 'lucide-react';
import TopHeader from '../components/layout/TopHeader';
import ViolationDetailModal from '../components/dashboard/ViolationDetailModal';
import { getViolations, exportToCsv } from '../services/api';
import { CLASS_LABELS_ID, VIOLATION_CLASSES, CAMERA_LOCATIONS } from '../constants/masterClasses';

const PAGE_SIZE = 15;

export default function ReportsPage() {
  const [violations, setViolations] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [selectedViolation, setSelectedViolation] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterClass, setFilterClass] = useState('');
  const [filterLocation, setFilterLocation] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    const res = await getViolations({
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
      class_name: filterClass || undefined,
      location: filterLocation && filterLocation !== 'Semua' ? filterLocation : undefined,
      date_from: dateFrom || undefined,
      date_to: dateTo || undefined,
    });
    setViolations(res?.items ?? res ?? []);
    setTotal(res?.total ?? (res?.items ?? res ?? []).length);
    setLoading(false);
  }, [page, filterClass, filterLocation, dateFrom, dateTo]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleExport = async () => {
    const all = await getViolations({ limit: 1000, offset: 0 });
    const items = all?.items ?? all ?? [];
    exportToCsv(items);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  // Client-side search filter
  const displayed = search
    ? violations.filter(v =>
        v.camera_name.toLowerCase().includes(search.toLowerCase()) ||
        v.location.toLowerCase().includes(search.toLowerCase()) ||
        v.missing_apd.some(a => a.toLowerCase().includes(search.toLowerCase()))
      )
    : violations;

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
              <h1 className="text-lg font-bold text-slate-100">Laporan & Audit APD</h1>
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
          <div className="flex items-center gap-2 mb-3">
            <Filter className="w-3.5 h-3.5 text-sky-400" />
            <span className="text-xs font-semibold text-slate-300">Filter Laporan</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {/* Search */}
            <div className="relative col-span-2 md:col-span-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
              <input
                id="search-filter"
                className="input-dark pl-8"
                placeholder="Cari kamera / area..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            {/* APD Class */}
            <select
              id="class-filter"
              className="input-dark"
              value={filterClass}
              onChange={e => { setFilterClass(e.target.value); setPage(1); }}
            >
              <option value="">Semua Jenis APD</option>
              {VIOLATION_CLASSES.map(cls => (
                <option key={cls} value={cls}>{CLASS_LABELS_ID[cls] ?? cls}</option>
              ))}
            </select>

            {/* Location */}
            <select
              id="location-filter"
              className="input-dark"
              value={filterLocation}
              onChange={e => { setFilterLocation(e.target.value); setPage(1); }}
            >
              {CAMERA_LOCATIONS.map(loc => (
                <option key={loc} value={loc}>{loc}</option>
              ))}
            </select>

            {/* Date range */}
            <div className="flex gap-2 col-span-2 md:col-span-1">
              <div className="relative flex-1">
                <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
                <input
                  id="date-from"
                  type="date"
                  className="input-dark pl-7 text-[11px]"
                  value={dateFrom}
                  onChange={e => { setDateFrom(e.target.value); setPage(1); }}
                />
              </div>
              <div className="relative flex-1">
                <Calendar className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-500" />
                <input
                  id="date-to"
                  type="date"
                  className="input-dark pl-7 text-[11px]"
                  value={dateTo}
                  onChange={e => { setDateTo(e.target.value); setPage(1); }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* ── Table ── */}
        <div className="glass-card overflow-hidden">
          {/* Table Header */}
          <div className="grid grid-cols-[auto_1fr_1fr_1fr_auto_auto] gap-4 px-4 py-3
                           border-b border-slate-800 text-[10px] font-semibold uppercase
                           tracking-wider text-slate-600">
            <span>#</span>
            <span>Waktu</span>
            <span>Kamera</span>
            <span>APD Hilang</span>
            <span>Conf.</span>
            <span>Detail</span>
          </div>

          {/* Rows */}
          <div className="divide-y divide-slate-800/50">
            {loading ? (
              Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-12 mx-4 my-2 rounded-lg bg-slate-800/30 animate-pulse" />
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
                              items-center hover:bg-slate-800/30 transition-colors"
                >
                  {/* Row number */}
                  <span className="text-[10px] text-slate-600 font-mono w-6">
                    {(page - 1) * PAGE_SIZE + idx + 1}
                  </span>

                  {/* Timestamp */}
                  <div>
                    <p className="text-xs text-slate-300 font-mono">
                      {new Date(v.timestamp).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </p>
                    <p className="text-[10px] text-slate-600">
                      {new Date(v.timestamp).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' })}
                    </p>
                  </div>

                  {/* Camera */}
                  <div>
                    <p className="text-xs text-slate-200 font-medium">{v.camera_name}</p>
                    <p className="text-[10px] text-sky-400 font-mono">{v.camera_id}</p>
                  </div>

                  {/* Missing APD */}
                  <div className="flex flex-wrap gap-1">
                    {v.missing_apd.map((cls) => (
                      <span key={cls} className="badge-violation text-[9px] px-1.5 py-0.5">
                        {CLASS_LABELS_ID[cls] ?? cls}
                      </span>
                    ))}
                  </div>

                  {/* Confidence */}
                  <span className={`text-xs font-mono font-semibold
                                    ${v.confidence >= 0.9 ? 'text-rose-400' : 'text-amber-400'}`}>
                    {Math.round(v.confidence * 100)}%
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
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800">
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
