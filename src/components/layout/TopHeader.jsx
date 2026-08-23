import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState, useRef } from 'react';
import { Activity, FileText, LogOut, Sun, Moon, Zap, Wifi, Settings, ChevronDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { getSystemHealth } from '../../services/api';

export default function TopHeader() {
  const { user, logout, isAdmin } = useAuth();
  const { isDark, toggle } = useTheme();
  const navigate = useNavigate();
  const [health, setHealth] = useState({ api_latency_ms: null, cameras_online: null, cameras_total: 0, status: 'loading' });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    let mounted = true;
    const poll = async () => {
      const data = await getSystemHealth();
      if (mounted) setHealth(data);
    };
    poll();
    const interval = setInterval(poll, 15000);
    return () => { mounted = false; clearInterval(interval); };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const systemOnline = health.status !== 'loading' && health.status !== 'error';
  const latency = health.api_latency_ms ?? '--';
  const isHighLatency = typeof latency === 'number' && latency > 50;

  return (
    <header
      id="top-header"
      className="sticky top-0 z-50 flex flex-wrap items-center justify-between gap-y-2 px-4 py-2.5
                 dark:bg-slate-950/95 bg-white/95
                 dark:border-slate-800 border-slate-200
                 border-b backdrop-blur-md"
      style={{ boxShadow: '0 1px 20px rgba(0,0,0,0.25)' }}
    >
      {/* ── LEFT: Logo & Status ── */}
      <div className="flex items-center gap-4 min-w-0">
        {/* Logo / Brand */}
        <Link to="/" className="flex items-center gap-2.5 group flex-shrink-0">
          <div className="relative w-8 h-8 flex items-center justify-center rounded-lg
                          bg-sky-500/10 border border-sky-500/30 group-hover:border-sky-400/60 transition-colors">
            <Zap className="w-4 h-4 text-sky-400" strokeWidth={2.5} />
            <div className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky-400
                            animate-pulse" style={{ boxShadow: '0 0 6px #38BDF8' }} />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight tracking-tight dark:text-slate-100 text-slate-900
                          group-hover:text-sky-500 transition-colors">
              PANTAU APD
            </p>
            <p className="text-[10px] leading-tight dark:text-slate-500 text-slate-500 font-medium tracking-wider">
              PLN IP UBP SEMARANG
            </p>
          </div>
        </Link>

        {/* Divider */}
        <div className="h-8 w-px dark:bg-slate-800 bg-slate-200 hidden sm:block" />

        {/* System Status */}
        <div className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border
                        ${systemOnline ? 'bg-emerald-500/5 border-emerald-500/20' : 'bg-rose-500/5 border-rose-500/20'}`}>
          <span className={systemOnline ? 'dot-online' : 'dot-violation'} />
          <span className={`text-xs font-semibold ${systemOnline ? 'text-emerald-400' : 'text-rose-400'}`}>
            {systemOnline ? 'SISTEM AKTIF' : 'SISTEM BERMASALAH'}
          </span>
        </div>

        {/* Camera Count */}
        <div className="hidden md:flex items-center gap-1.5 text-xs text-slate-400">
          <Wifi className="w-3.5 h-3.5 text-sky-500" />
          <span>
            <span className="text-sky-400 font-semibold">{health.cameras_online ?? '—'}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-500">{health.cameras_total} kamera</span>
          </span>
        </div>
      </div>

      {/* ── CENTER: Jetson Latency ── */}
      <div className="hidden lg:flex items-center gap-2 flex-shrink-0">
        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border font-mono text-xs
                         ${isHighLatency
                           ? 'bg-amber-500/10 border-amber-500/30 text-amber-500 dark:text-amber-400'
                           : 'dark:bg-slate-800/80 bg-slate-100 dark:border-slate-700 border-slate-300 dark:text-slate-300 text-slate-700'}`}>
          <Activity className={`w-3.5 h-3.5 ${isHighLatency ? 'text-amber-400' : 'text-sky-400'}`} />
          <span>API:</span>
          <span className={`font-semibold ${isHighLatency ? 'dark:text-amber-300 text-amber-600' : 'dark:text-sky-300 text-sky-600'}`}>
            {typeof latency === 'number' ? `${latency} ms` : latency}
          </span>
        </div>
      </div>

      {/* ── RIGHT: Actions ── */}
      <div className="flex items-center gap-1">
        {/* Reports */}
        <Link
          to="/reports"
          id="nav-reports"
          className="btn-ghost flex items-center gap-1.5 text-xs"
        >
          <FileText className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Laporan</span>
        </Link>

        {/* Dark Mode Toggle */}
        <button
          id="theme-toggle"
          onClick={toggle}
          title={isDark ? 'Ganti ke Light Mode' : 'Ganti ke Dark Mode'}
          className="btn-ghost p-2"
        >
          {isDark
            ? <Sun className="w-4 h-4 text-amber-400" />
            : <Moon className="w-4 h-4 text-slate-400" />}
        </button>

        {/* Profile Dropdown */}
        {user && (
          <div className="relative ml-1 pl-2 dark:border-slate-800 border-slate-200 border-l" ref={menuRef}>
            <button
              id="user-profile-btn"
              onClick={() => setMenuOpen(o => !o)}
              className="flex items-center gap-2 p-1 rounded-lg dark:hover:bg-slate-800/40 hover:bg-slate-100 transition-colors"
            >
              <div className="w-7 h-7 rounded-full bg-sky-500/20 border border-sky-500/40
                              flex items-center justify-center text-xs font-bold text-sky-400">
                {user.avatar}
              </div>
              <div className="hidden sm:block text-left">
                <p className="text-xs font-medium dark:text-slate-300 text-slate-700 leading-tight">{user.name}</p>
                <p className="text-[10px] dark:text-slate-500 text-slate-500 leading-tight capitalize">{user.role}</p>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:block" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-48 glass-card p-1 shadow-2xl z-50 animate-fade-in">
                <div className="px-3 py-2 border-b dark:border-slate-800 border-slate-200">
                  <p className="text-xs font-bold dark:text-slate-200 text-slate-800">{user.name}</p>
                  <p className="text-[10px] text-slate-400 capitalize">{user.role} Account</p>
                </div>

                {isAdmin() && (
                  <Link
                    to="/settings"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 text-xs rounded-md dark:text-slate-300 text-slate-700
                               hover:bg-sky-500/10 hover:text-sky-400 transition-colors"
                  >
                    <Settings className="w-4 h-4 text-sky-400" />
                    Pengaturan System
                  </Link>
                )}

                <button
                  id="logout-btn"
                  onClick={handleLogout}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs rounded-md text-rose-400
                             hover:bg-rose-500/10 transition-colors text-left"
                >
                  <LogOut className="w-4 h-4" />
                  Logout
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
