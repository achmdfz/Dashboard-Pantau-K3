import { createContext, useContext, useState } from 'react';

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

const BASE_URL = 'http://192.168.2.115:8000';

/**
 * Credential registry — fallback when backend is unreachable.
 * In production the backend's /auth/login is the source of truth.
 */
const CREDENTIAL_MAP = {
  admin:    { password: 'PLN@Admin2024',  id: 1, name: 'Administrator',  role: ROLES.ADMIN,    avatar: 'A' },
  k3spv:    { password: 'PLN@K3spv2024', id: 2, name: 'K3 Supervisor',   role: ROLES.MANAGER,  avatar: 'K' },
  operator: { password: 'PLN@Ops2024',   id: 3, name: 'Operator',        role: ROLES.OPERATOR, avatar: 'O' },
};

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem('pln_apd_user');
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  /**
   * Login with username + password.
   * 1. Tries the real FastAPI backend (POST /auth/login).
   * 2. Falls back to the local CREDENTIAL_MAP if backend is unreachable.
   * Returns { ok: true } on success or { ok: false, message: '...' } on failure.
   */
  const login = async (username, password) => {
    // ── 1. Try real backend ───────────────────────────────────────────────
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim().toLowerCase(), password }),
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        // Store JWT for authenticated API calls (snapshots, etc.)
        localStorage.setItem('pln_apd_token', data.access_token);
        const sessionUser = {
          ...data.user,
          avatar: data.user.name?.[0]?.toUpperCase() ?? 'U',
        };
        setUser(sessionUser);
        localStorage.setItem('pln_apd_user', JSON.stringify(sessionUser));
        return { ok: true };
      }

      if (res.status === 401) {
        return { ok: false, message: 'Username atau kata sandi salah.' };
      }
      // Other HTTP error — fall through to local fallback
    } catch {
      // Backend unreachable — fall through to local fallback
    }

    // ── 2. Local credential fallback (demo / offline mode) ───────────────
    const record = CREDENTIAL_MAP[username.toLowerCase().trim()];
    if (!record) return { ok: false, message: 'Username tidak ditemukan.' };
    if (record.password !== password) return { ok: false, message: 'Kata sandi salah.' };

    const { password: _, ...userData } = record;
    const sessionUser = { ...userData, username: username.toLowerCase().trim() };
    setUser(sessionUser);
    localStorage.setItem('pln_apd_user', JSON.stringify(sessionUser));
    // No real token available in fallback mode
    localStorage.removeItem('pln_apd_token');
    return { ok: true };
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
