import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts';
import { BarChart2, MapPin } from 'lucide-react';
import { getAnalytics } from '../../services/api';
import { CLASS_LABELS_ID } from '../../constants/masterClasses';
import { useTheme } from '../../context/ThemeContext';
import MultiSelect from './MultiSelect';
import useCameraLocations from '../../hooks/useCameraLocations';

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
  const locationOptions = useCameraLocations();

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
      
      // Deduplicate & aggregate counts by canonical class_name so each APD class gets exactly 1 bar
      const map = new Map();
      for (const item of res) {
        const canonical = item.class_name;
        if (!map.has(canonical)) {
          map.set(canonical, {
            ...item,
            class_name: canonical,
            count: item.count || 0,
            byLocation: item.byLocation ? { ...item.byLocation } : null,
          });
        } else {
          const entry = map.get(canonical);
          entry.count += (item.count || 0);
          if (item.byLocation) {
            entry.byLocation = entry.byLocation || {};
            for (const [loc, count] of Object.entries(item.byLocation)) {
              entry.byLocation[loc] = (entry.byLocation[loc] || 0) + count;
            }
          }
        }
      }

      const formatted = [...map.values()].map((item) => ({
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
        <MultiSelect
          options={locationOptions}
          selected={selectedLocations}
          onChange={setSelectedLocations}
          icon={MapPin}
          label="Lokasi"
          allLabel="Semua Lokasi"
          align="right"
        />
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
