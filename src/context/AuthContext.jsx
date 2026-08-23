import { createContext, useContext, useEffect, useState } from 'react';
import { API_BASE_URL } from '../config';

export const ROLES = {
  ADMIN: 'admin',
  MANAGER: 'manager',
  OPERATOR: 'operator',
};

export const ROLE_LABELS = {
  admin: 'Admin',
  manager: 'Manager / K3 SPV',
  operator: 'Operator',
};

const AuthContext = createContext(null);

function sessionUserFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const payload = JSON.parse(atob(padded));
    if (!payload.sub || (payload.exp && payload.exp * 1000 <= Date.now())) return null;

    const role = Object.values(ROLES).includes(payload.role) ? payload.role : ROLES.OPERATOR;
    const username = String(payload.sub);
    return {
      username,
      name: username,
      role,
      avatar: username[0]?.toUpperCase() ?? 'U',
    };
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const token = localStorage.getItem('pln_apd_token');
      const sessionUser = sessionUserFromToken(token);
      if (!sessionUser) {
        localStorage.removeItem('pln_apd_token');
        localStorage.removeItem('pln_apd_user');
        return null;
      }
      localStorage.setItem('pln_apd_user', JSON.stringify(sessionUser));
      return sessionUser;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const clearInvalidSession = () => {
      setUser(null);
      localStorage.removeItem('pln_apd_user');
      localStorage.removeItem('pln_apd_token');
    };
    window.addEventListener('auth:unauthorized', clearInvalidSession);
    return () => window.removeEventListener('auth:unauthorized', clearInvalidSession);
  }, []);

  /**
   * Login with username + password.
   * Authenticates against the backend (POST /api/v1/login).
   * Returns { ok: true } on success or { ok: false, message: '...' } on failure.
   */
  const login = async (username, password) => {
    // ── 1. Try real backend ───────────────────────────────────────────────
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      // Backend uses OAuth2PasswordRequestForm — form-urlencoded, not JSON.
      const body = new URLSearchParams({
        username: username.trim().toLowerCase(),
        password,
      }).toString();
      const res = await fetch(`${API_BASE_URL}/api/v1/login`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const sessionUser = sessionUserFromToken(data.access_token);
        if (!sessionUser) {
          return { ok: false, message: 'Backend mengembalikan token login yang tidak valid.' };
        }
        localStorage.setItem('pln_apd_token', data.access_token);
        setUser(sessionUser);
        localStorage.setItem('pln_apd_user', JSON.stringify(sessionUser));
        return { ok: true };
      }

      if (res.status === 401) {
        return { ok: false, message: 'Username atau kata sandi salah.' };
      }
      return { ok: false, message: `Login gagal (server mengembalikan ${res.status}).` };
    } catch (error) {
      const unavailable = error?.name === 'AbortError'
        ? 'Koneksi ke backend habis waktu.'
        : 'Backend tidak dapat dihubungi.';
      return { ok: false, message: unavailable };
    }
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem('pln_apd_user');
    localStorage.removeItem('pln_apd_token');
  };

  const hasRole = (...roles) => user && roles.includes(user.role);
  const isAdmin   = () => hasRole(ROLES.ADMIN);
  const isManager = () => hasRole(ROLES.ADMIN, ROLES.MANAGER);
  const isOperator = () => !!user;

  return (
    <AuthContext.Provider value={{ user, login, logout, hasRole, isAdmin, isManager, isOperator }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
