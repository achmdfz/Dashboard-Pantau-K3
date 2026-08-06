import { useState, useEffect, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts';
import { BarChart2, ChevronDown, Check, MapPin } from 'lucide-react';
import { getAnalytics } from '../../services/api';
import { CLASS_LABELS_ID, CAMERA_LOCATIONS } from '../../constants/masterClasses';
import { useTheme } from '../../context/ThemeContext';

// All real locations, excluding the "Semua" (all) pseudo-entry.
const LOCATIONS = CAMERA_LOCATIONS.filter((l) => l !== 'Semua');

/**
 * Multi-select dropdown for the location filter. A button-row of 9 locations
 * doesn't scale (used to be 5) and only supports one at a time — this lets
 * you compare several areas' violation stats side by side, or none selected
 * meaning "all locations".
 */
function LocationMultiSelect({ selected, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [open]);

  const toggle = (loc) => {
    const next = new Set(selected);
    next.has(loc) ? next.delete(loc) : next.add(loc);
    onChange(next);
  };

  const label = selected.size === 0
    ? 'Semua Lokasi'
    : selected.size === 1
      ? [...selected][0]
      : `${selected.size} Lokasi Dipilih`;

  return (
    <div className="relative" ref={ref}>
      <button
        id="location-multiselect-trigger"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium
                   dark:bg-slate-800/80 bg-slate-200/80 dark:border-slate-700/50 border-slate-300/50
                   border dark:text-slate-300 text-slate-700 hover:border-sky-500/50 transition-colors"
      >
        <MapPin className="w-3 h-3 text-sky-400" />
        {label}
        <ChevronDown className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 w-52 z-20 glass-card p-1.5 space-y-0.5 shadow-xl animate-fade-in">
          <button
            onClick={() => onChange(new Set())}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left transition-colors
                        ${selected.size === 0 ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-slate-700/30 dark:text-slate-300 text-slate-700'}`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0
                              ${selected.size === 0 ? 'bg-sky-500 border-sky-500' : 'border-slate-600'}`}>
              {selected.size === 0 && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
            </div>
            Semua Lokasi
          </button>
          <div className="h-px dark:bg-slate-700/50 bg-slate-300/50 my-1" />
          {LOCATIONS.map((loc) => {
            const isChecked = selected.has(loc);
            return (
              <button
                key={loc}
                id={`location-option-${loc.toLowerCase().replace(/\s+/g, '-')}`}
                onClick={() => toggle(loc)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left transition-colors
                            ${isChecked ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-slate-700/30 dark:text-slate-300 text-slate-700'}`}
              >
                <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0
                                  ${isChecked ? 'bg-sky-500 border-sky-500' : 'border-slate-600'}`}>
                  {isChecked && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                </div>
                {loc}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Custom Recharts tooltip. When 2+ locations are selected, breaks the total
 * down per location instead of just showing the combined number — that's
 * the whole point of picking several areas to compare.
 */
function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload; // the actual data object for this bar
  const byLocation = row.byLocation;

  return (
    <div className="glass-card px-3 py-2 text-xs min-w-[140px]">
      <p className="text-slate-400 mb-1.5 font-medium">{row.label}</p>
      {byLocation ? (
        <div className="space-y-1">
          {Object.entries(byLocation).map(([loc, count]) => (
            <div key={loc} className="flex items-center justify-between gap-3">
              <span className="text-slate-500">{loc}</span>
              <span className="text-sky-400 font-mono font-semibold">{count}</span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 pt-1 mt-1 border-t dark:border-slate-700 border-slate-200">
            <span className="text-slate-400 font-medium">Total</span>
            <span className="text-sky-400 font-mono font-bold">{row.count}</span>
          </div>
        </div>
      ) : (
        <p className="text-sky-400 font-bold text-sm">{row.count} <span className="text-slate-500 font-normal">pelanggaran</span></p>
      )}
    </div>
  );
}

/** Bar colors cycling between PLN cyan and PLN gold */
const BAR_COLORS = ['#00A3E0', '#38BDF8', '#0EA5E9', '#FFC72C', '#FBBF24'];

export default function AnalyticsChart() {
  const { isDark } = useTheme();
  const [data, setData] = useState([]);
  const [selectedLocations, setSelectedLocations] = useState(new Set()); // empty = all
  const [loading, setLoading] = useState(true);

  // Dynamic colors for Recharts SVG elements (can't use Tailwind classes here)
  const gridColor  = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor  = isDark ? '#64748B' : '#94A3B8';
  const labelColor = isDark ? '#94A3B8' : '#64748B';

  useEffect(() => {
    let mounted = true;
    setLoading(true);

    const fetchCounts = selectedLocations.size <= 1
      ? getAnalytics({ location: [...selectedLocations][0] }).then((res) => (res ?? []).map((item) => ({ ...item, byLocation: null })))
      : Promise.all([...selectedLocations].map((loc) => getAnalytics({ location: loc }).then((res) => [loc, res ?? []]))).then((perLocation) => {
          const totals = new Map(); // class_name -> { count, byLocation }
          for (const [loc, res] of perLocation) {
            for (const item of res) {
              if (!totals.has(item.class_name)) totals.set(item.class_name, { count: 0, byLocation: {} });
              const entry = totals.get(item.class_name);
              entry.count += item.count;
              entry.byLocation[loc] = item.count;
            }
          }
          return [...totals.entries()].map(([class_name, { count, byLocation }]) => ({ class_name, count, byLocation }));
        });

    fetchCounts.then((res) => {
      if (!mounted) return;
      const formatted = res.map((item) => ({
        ...item,
        label: CLASS_LABELS_ID[item.class_name] ?? item.class_name,
        shortLabel: (CLASS_LABELS_ID[item.class_name] ?? item.class_name)
          .replace('Tanpa ', '')
          .replace('Sarung Tangan', 'S.Tangan'),
      }));
      setData(formatted);
      setLoading(false);
    });
    return () => { mounted = false; };
  }, [selectedLocations]);

  const totalViolations = data.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="glass-card flex flex-col h-full p-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-shrink-0">
        <div className="flex items-center gap-2">
          <BarChart2 className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold dark:text-slate-200 text-slate-800">Statistik Pelanggaran APD</h3>
          <span className="badge-violation text-[10px]">
            {totalViolations} total
          </span>
        </div>

        {/* Location Filter — multi-select dropdown */}
        <LocationMultiSelect selected={selectedLocations} onChange={setSelectedLocations} />
      </div>

      {/* Chart */}
      <div className="flex-1 min-h-0">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <div className="text-xs text-slate-500 animate-pulse">Memuat data...</div>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 20, right: 16, left: -20, bottom: 0 }} barSize={40}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="shortLabel"
                tick={{ fill: tickColor, fontSize: 10, fontFamily: 'Inter' }}
                axisLine={{ stroke: gridColor }}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: tickColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ fill: 'rgba(56,189,248,0.05)' }} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                <LabelList
                  dataKey="count"
                  position="top"
                  style={{ fill: labelColor, fontSize: 10, fontFamily: 'JetBrains Mono' }}
                />
                {data.map((entry, index) => (
                  <Cell key={entry.class_name} fill={BAR_COLORS[index % BAR_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
