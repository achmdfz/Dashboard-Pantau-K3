import { useState, useEffect } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList,
} from 'recharts';
import { BarChart2 } from 'lucide-react';
import { getAnalytics } from '../../services/api';
import { CLASS_LABELS_ID, CAMERA_LOCATIONS } from '../../constants/masterClasses';
import { useTheme } from '../../context/ThemeContext';

const LOCATION_FILTERS = CAMERA_LOCATIONS; // ['Semua', 'Boiler', ...]

/** Custom Recharts tooltip */
function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0];
  return (
    <div className="glass-card px-3 py-2 text-xs">
      <p className="text-slate-400 mb-1">{CLASS_LABELS_ID[item.name] ?? item.name}</p>
      <p className="text-sky-400 font-bold text-sm">{item.value} <span className="text-slate-500 font-normal">pelanggaran</span></p>
    </div>
  );
}

/** Bar colors cycling between PLN cyan and PLN gold */
const BAR_COLORS = ['#00A3E0', '#38BDF8', '#0EA5E9', '#FFC72C', '#FBBF24'];

export default function AnalyticsChart() {
  const { isDark } = useTheme();
  const [data, setData] = useState([]);
  const [activeLocation, setActiveLocation] = useState('Semua');
  const [loading, setLoading] = useState(true);

  // Dynamic colors for Recharts SVG elements (can't use Tailwind classes here)
  const gridColor  = isDark ? '#1E293B' : '#E2E8F0';
  const tickColor  = isDark ? '#64748B' : '#94A3B8';
  const labelColor = isDark ? '#94A3B8' : '#64748B';

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    getAnalytics({ location: activeLocation }).then((res) => {
      if (!mounted) return;
      const formatted = (res ?? []).map((item) => ({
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
  }, [activeLocation]);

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

        {/* Location Filter Toggles */}
        <div className="flex items-center gap-1 p-1 dark:bg-slate-800/80 bg-slate-200/80
                        rounded-lg dark:border-slate-700/50 border-slate-300/50 border">
          {LOCATION_FILTERS.map((loc) => (
            <button
              key={loc}
              id={`filter-${loc.toLowerCase().replace(' ', '-')}`}
              onClick={() => setActiveLocation(loc)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all duration-200
                         ${activeLocation === loc
                           ? 'bg-sky-500 text-white shadow-md shadow-sky-500/20'
                           : 'dark:text-slate-400 text-slate-600 dark:hover:text-slate-200 hover:text-slate-900 dark:hover:bg-slate-700 hover:bg-slate-300'}`}
            >
              {loc}
            </button>
          ))}
        </div>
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
              <Bar dataKey="count" name="class_name" radius={[6, 6, 0, 0]}>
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
