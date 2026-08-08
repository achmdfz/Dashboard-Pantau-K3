import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Zap, Eye, EyeOff, User, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Username dan kata sandi wajib diisi.');
      return;
    }
    setLoading(true);
    setError('');
    const result = await login(username, password);
    if (result.ok) {
      navigate('/');
    } else {
      setError(result.message);
      setLoading(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-4"
      style={{
        backgroundImage: `
          radial-gradient(ellipse 80% 60% at 50% -10%, rgba(0,163,224,0.12), transparent),
          radial-gradient(ellipse 40% 40% at 85% 90%, rgba(255,199,44,0.06), transparent)
        `,
      }}
    >
      <div className="w-full max-w-sm animate-fade-in">

        {/* Brand Header */}
        <div className="text-center mb-8">
          <div
            className="inline-flex items-center justify-center w-16 h-16 rounded-2xl mb-4"
            style={{
              background: 'rgba(0,163,224,0.1)',
              border: '1px solid rgba(0,163,224,0.3)',
              boxShadow: '0 0 30px rgba(0,163,224,0.2)',
            }}
          >
            <Zap className="w-8 h-8 text-sky-400" strokeWidth={2.5} />
          </div>
          <h1 className="text-2xl font-bold mb-1 dark:text-white text-slate-900">PANTAU APD</h1>
          <p className="text-sm dark:text-slate-400 text-slate-600">PT PLN Indonesia Power UBP Semarang</p>
          <p className="text-xs dark:text-slate-600 text-slate-500 mt-1">Sistem Monitoring K3 — APD Real-Time</p>
        </div>

        {/* Login Card */}
        <form onSubmit={handleLogin} className="glass-card p-6 space-y-4">

          <div>
            <label
              htmlFor="username"
              className="block text-xs font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 mb-1.5"
            >
              Username
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-slate-600 text-slate-400" />
              <input
                id="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={e => { setUsername(e.target.value); setError(''); }}
                placeholder="Masukkan username..."
                className="input-field !pl-9"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold uppercase tracking-wider dark:text-slate-500 text-slate-500 mb-1.5"
            >
              Kata Sandi
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 dark:text-slate-600 text-slate-400" />
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={e => { setPassword(e.target.value); setError(''); }}
                placeholder="Masukkan kata sandi..."
                className="input-field !pl-9 !pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(p => !p)}
                className="absolute right-3 top-1/2 -translate-y-1/2 dark:text-slate-500 text-slate-400
                           hover:text-sky-500 transition-colors"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="px-3 py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500 dark:text-rose-400">
              {error}
            </div>
          )}

          {/* Submit */}
          <button
            id="login-submit"
            type="submit"
            disabled={loading}
            className="btn-primary w-full flex items-center justify-center gap-2 py-2.5 mt-2 disabled:opacity-50"
          >
            {loading ? (
              <>
                <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                Memverifikasi...
              </>
            ) : (
              <>
                <Zap className="w-4 h-4" />
                Masuk ke Sistem
              </>
            )}
          </button>
        </form>

        <p className="text-center text-[10px] dark:text-slate-700 text-slate-400 mt-4">
          PLN APD Monitor v1.0 · UBP Semarang · K3 Division
        </p>
      </div>
    </div>
  );
}
