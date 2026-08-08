/**
 * API Service Layer
 * Target: http://192.168.2.168:8000 (the real, live FastAPI + Postgres backend —
 * zakaau/Backend-APD_Detection. Verify this is still the right host before
 * trusting anything below: curl http://192.168.2.115:8000/api/v1/kamera
 * should return real camera rows, not a connection error.)
 *
 * DATA FLOW CLARIFICATION (updated to match what's ACTUALLY live, per
 * INTEGRATION.md — the backend does not implement the original
 * HANDOFF_TO_ANTIGRAVITY.md contract):
 *   - Routes are Indonesian (/api/v1/kamera, /api/v1/pelanggaran/terbaru, ...)
 *   - violation_type is stored in Indonesian ("Tidak Memakai Helm"), not
 *     English YOLO labels. This file translates it back to English
 *     ("no helmet") on the way in, using the reverse of CLASS_MAPPER from
 *     YoloV8_PPE_Research/scripts/test_video_bytetrack_roi_online_v4.py,
 *     so the rest of the app can keep using MASTER_CLASSES / CLASS_LABELS_ID
 *     unchanged.
 *   - apd_wajib is a comma-separated string of short DB codes ("helm",
 *     "safetyglass", ...), not JSON, not English. Translated the same way.
 *   - KNOWN DB BUG (see INTEGRATION.md): some kamera.apd_wajib values contain
 *     "seaftyboots" (typo) instead of "safetyboots". A temporary shim below
 *     maps it to "no boots" so the FE displays correctly — the real fix is
 *     correcting the DB value, this shim should be deleted once that happens.
 *
 * MOCK MODE:
 *   When the backend is unreachable OR a route 404s, data falls back to
 *   MOCK_VIOLATIONS. Every apiFetch call now logs which one happened —
 *   watch the browser console for ✅ REAL vs ⚠️ MOCK tags, or check
 *   getConnectionStatus() / getConnectionLog() for the last N calls.
 */

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://192.168.2.168:8000').replace(/\/$/, '');
const TIMEOUT_MS = 4000;

/** Return Authorization header if a JWT is stored in localStorage. */
function getAuthHeaders() {
  try {
    const stored = localStorage.getItem('pln_apd_token');
    if (stored) return { Authorization: `Bearer ${stored}` };
  } catch { /* ignore */ }
  return {};
}

// ─────────────────────────────────────────────────────────────────────────────
// Connection status tracking — the actual answer to "am I on mock or real?"
// ─────────────────────────────────────────────────────────────────────────────

let _lastStatus = { path: null, ok: null, ts: null };
const _log = [];

/** Status of the most recent API call: { path, ok, ts } */
export function getConnectionStatus() {
  return _lastStatus;
}

/** Last 20 calls, most recent first — for a debug panel or console.table() */
export function getConnectionLog() {
  return [..._log].reverse();
}

async function apiFetch(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...options.headers,
      },
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    _lastStatus = { path, ok: true, ts: Date.now() };
    _log.push(_lastStatus);
    if (_log.length > 20) _log.shift();
    console.info(`✅ [API] REAL backend — ${path}`);
    return data;
  } catch (err) {
    clearTimeout(timer);
    _lastStatus = { path, ok: false, ts: Date.now() };
    _log.push(_lastStatus);
    if (_log.length > 20) _log.shift();
    console.warn(`⚠️ [API] MOCK fallback — ${path} (${err.message})`);
    return null;
  }
}

/**
 * Fetch a violation snapshot image from the backend's /static/ mount.
 * Real backend serves plain files with no auth — headers are harmless
 * to include but not required.
 */
export async function fetchSnapshotBlob(snapshotPath) {
  if (!snapshotPath) return null;
  const filename = snapshotPath.split('/').pop();
  if (!filename) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}/static/${encodeURIComponent(filename)}`, {
      signal: controller.signal,
      headers: getAuthHeaders(),
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    clearTimeout(timer);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Translation layer — mirrors the ML repo's CLASS_MAPPER / YOLO_TO_DB_MAP
// exactly. If the ML script's dictionaries change, update these too.
// ─────────────────────────────────────────────────────────────────────────────

const ID_TO_EN_VIOLATION = {
  'Tidak Memakai Helm': 'no helmet',
  'Tidak Memakai Kacamata Safety': 'no glasses',
  'Tidak Memakai Sepatu Safety': 'no boots',
  'Tidak Memakai Sarung Tangan Safety': 'no gloves',
  'Tidak Memakai Wearpack': 'no wearpack',
};

const DB_CODE_TO_EN = {
  helm: 'no helmet',
  safetyglass: 'no glasses',
  wearpack: 'no wearpack',
  safetyboots: 'no boots',
  safetygloves: 'no gloves',
  // Temporary shim for the known DB typo — see INTEGRATION.md. Remove once
  // the seeded kamera.apd_wajib data is corrected.
  seaftyboots: 'no boots',
  // CAM-COAL-01/02 use "glasses" instead of "safetyglass" in apd_wajib —
  // same kind of inconsistent DB seeding as the typo above.
  glasses: 'no glasses',
};

// Reverse of the canonical (non-typo) entries above — used when *writing*
// apd_wajib back to the backend, so we always write the correct DB code
// regardless of which shim happened to produce the English label.
const EN_TO_DB_CODE = {
  'no helmet': 'helm',
  'no glasses': 'safetyglass',
  'no wearpack': 'wearpack',
  'no boots': 'safetyboots',
  'no gloves': 'safetygloves',
};

// /api/v1/statistik/jenis returns `jenis` already in English ("no wearpack"),
// unlike /api/v1/pelanggaran/terbaru's Indonesian jenis_pelanggaran — an
// inconsistency between the two backend endpoints. It happens to be harmless
// since the passthrough value already matches our internal English keys, but
// don't spam a false "unrecognized" warning for what's actually a known value.
const KNOWN_EN_VIOLATIONS = new Set(Object.values(ID_TO_EN_VIOLATION));

function translateViolationType(idStr) {
  if (KNOWN_EN_VIOLATIONS.has(idStr)) return idStr;
  const en = ID_TO_EN_VIOLATION[idStr];
  if (!en) {
    console.warn(`[API] Unrecognized violation_type "${idStr}" — passing through untranslated`);
    return idStr;
  }
  return en;
}

function parseRequiredClasses(apdWajibStr) {
  if (!apdWajibStr) return [];
  return apdWajibStr.split(',').map((tok) => {
    const key = tok.trim().toLowerCase();
    const en = DB_CODE_TO_EN[key];
    if (!en) {
      console.warn(`[API] Unrecognized apd_wajib code "${tok}" — passing through untranslated`);
      return key;
    }
    return en;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// MOCK DATA — single source of truth: MOCK_VIOLATIONS (unchanged)
// ─────────────────────────────────────────────────────────────────────────────

const VIOLATION_TYPES = ['no helmet', 'no glasses', 'no boots', 'no gloves', 'no wearpack'];

let MOCK_CAMERAS = [
  { id: 'CAM-001', name: 'Boiler Unit 1',     location: 'Boiler',        rtsp: 'rtsp://192.168.2.100:554/stream1', status: 'online',    fps: 24, latency_ms: 28 },
  { id: 'CAM-002', name: 'Boiler Unit 2',     location: 'Boiler',        rtsp: 'rtsp://192.168.2.101:554/stream1', status: 'violation', fps: 22, latency_ms: 31 },
  { id: 'CAM-003', name: 'Coal Handling 1',   location: 'Coal Handling', rtsp: 'rtsp://192.168.2.102:554/stream1', status: 'online',    fps: 25, latency_ms: 26 },
  { id: 'CAM-004', name: 'Turbin Hall A',     location: 'Turbin',        rtsp: 'rtsp://192.168.2.103:554/stream1', status: 'violation', fps: 23, latency_ms: 35 },
  { id: 'CAM-005', name: 'Switchyard Gate',   location: 'Switchyard',    rtsp: 'rtsp://192.168.2.104:554/stream1', status: 'online',    fps: 24, latency_ms: 29 },
  { id: 'CAM-006', name: 'Control Room Exit', location: 'Control Room',  rtsp: 'rtsp://192.168.2.105:554/stream1', status: 'offline',   fps: 0,  latency_ms: null },
];

function _randomViolation(index) {
  const cam = MOCK_CAMERAS[Math.floor(Math.random() * 5)];
  const missing = VIOLATION_TYPES.filter(() => Math.random() > 0.55).slice(0, 3);
  if (missing.length === 0) missing.push(VIOLATION_TYPES[Math.floor(Math.random() * VIOLATION_TYPES.length)]);
  const minsAgo = index * 3 + Math.floor(Math.random() * 4);
  return {
    id: 1000 + index,
    camera_id:   cam.id,
    camera_name: cam.name,
    location:    cam.location,
    timestamp:   new Date(Date.now() - minsAgo * 60000).toISOString(),
    missing_apd: missing,
    snapshot_path: null,
    confidence: +(0.75 + Math.random() * 0.22).toFixed(2),
  };
}

const MOCK_VIOLATIONS = Object.freeze(Array.from({ length: 40 }, (_, i) => _randomViolation(i)));

function _deriveAnalytics(location) {
  const source = location && location !== 'Semua'
    ? MOCK_VIOLATIONS.filter(v => v.location === location)
    : MOCK_VIOLATIONS;
  const counts = Object.fromEntries(VIOLATION_TYPES.map(t => [t, 0]));
  source.forEach(v => v.missing_apd.forEach(cls => { if (cls in counts) counts[cls]++; }));
  return VIOLATION_TYPES.map(cls => ({ class_name: cls, count: counts[cls] }));
}

function _deriveCameraRecap() {
  const vCounts = Object.fromEntries(MOCK_CAMERAS.map(c => [c.id, 0]));
  MOCK_VIOLATIONS.forEach(v => { if (v.camera_id in vCounts) vCounts[v.camera_id]++; });
  return MOCK_CAMERAS.map(c => ({
    camera_id:        c.id,
    name:             c.name,
    location:         c.location,
    status:           c.status,
    total_violations: vCounts[c.id] ?? 0,
  })).sort((a, b) => b.total_violations - a.total_violations);
}

// ─────────────────────────────────────────────────────────────────────────────
// Camera API
// ─────────────────────────────────────────────────────────────────────────────

export async function getCameras() {
  const raw = await apiFetch('/api/v1/kamera');
  if (!raw) return MOCK_CAMERAS;
  // Real backend has no per-camera online/violation/offline signal yet
  // (no heartbeat table — see INTEGRATION.md). Defaulting to 'online'.
  return raw.map((k) => ({
    id: k.id_kamera,
    name: k.nama_kamera,
    location: k.lokasi_area,
    rtsp: k.rtsp_url ?? null,
    snapshot_url: k.snapshot_url ?? null,
    status: 'online',
    fps: null,
    latency_ms: null,
    required_classes: parseRequiredClasses(k.apd_wajib),
    roi_enabled: k.roi_enabled ?? false,
    roi_points: k.roi_points ?? [],
  }));
}

export async function getCameraById(id) {
  const cams = await getCameras();
  return cams.find((c) => c.id === id) ?? null;
}

// Still not implemented on the real backend — there's a create route
// (POST /api/v1/kamera) and an APD-rules route, but no general "edit name/
// location/rtsp" or "delete" route yet. Stays mock-only until those exist.
export async function updateCamera(id, payload) {
  const data = await apiFetch(`/cameras/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  return data ?? { ...MOCK_CAMERAS.find(c => c.id === id), ...payload };
}

/**
 * Real backend: /api/v1/kamera/{id}/apd with { apd_wajib: "helm,wearpack,..." }.
 * The route is declared for both PUT and PATCH server-side, but only PATCH is
 * actually live right now (confirmed via OPTIONS — PUT isn't in the Allow header).
 */
export async function updateCameraRules(id, rules) {
  const apd_wajib = rules.map((r) => EN_TO_DB_CODE[r]).filter(Boolean).join(',');
  const data = await apiFetch(`/api/v1/kamera/${id}/apd`, {
    method: 'PATCH',
    body: JSON.stringify({ apd_wajib }),
  });
  return data ?? { camera_id: id, required_classes: rules };
}

/**
 * Real backend: POST or PUT /api/v1/kamera/{id}/roi with a JSON body —
 * { roi_enabled, roi_points, frame_width, frame_height } (frame dimensions
 * are optional server-side, defaulting to 1920x1080, but we always know the
 * reference image's real size so send it for accuracy).
 * Returns null on failure so the caller can tell the save actually failed
 * instead of always claiming success.
 */
export async function updateCameraRoi(id, { roiEnabled, roiPoints, frameWidth, frameHeight }) {
  return apiFetch(`/api/v1/kamera/${id}/roi`, {
    method: 'POST',
    body: JSON.stringify({
      roi_enabled: roiEnabled,
      roi_points: roiPoints,
      frame_width: frameWidth,
      frame_height: frameHeight,
    }),
  });
}

/** Real backend: POST /api/v1/kamera with { id_kamera, nama_kamera, lokasi_area, apd_wajib, rtsp_url } */
export async function addCamera(payload) {
  const id = payload.id?.trim() || `CAM-${String(MOCK_CAMERAS.length + 1).padStart(3, '0')}`;
  const data = await apiFetch('/api/v1/kamera', {
    method: 'POST',
    body: JSON.stringify({
      id_kamera: id,
      nama_kamera: payload.name,
      lokasi_area: payload.location,
      // No APD picker in the Add Camera form yet — sensible default,
      // editable afterwards via the APD Wajib rules editor.
      apd_wajib: payload.apd_wajib ?? 'helm,wearpack,safetyboots',
      rtsp_url: payload.rtsp || null,
    }),
  });
  if (data) return { id, name: payload.name, location: payload.location, rtsp: payload.rtsp ?? null, status: 'online', fps: 0, latency_ms: null };
  const newCam = {
    id,
    name: payload.name ?? 'Kamera Baru',
    location: payload.location ?? 'Boiler',
    rtsp: payload.rtsp ?? `rtsp://192.168.2.${100 + MOCK_CAMERAS.length}:554/stream1`,
    status: 'online',
    fps: 0,
    latency_ms: null,
  };
  MOCK_CAMERAS = [...MOCK_CAMERAS, newCam];
  return newCam;
}

// Still not implemented on the real backend — no DELETE route yet.
export async function deleteCamera(id) {
  const data = await apiFetch(`/cameras/${id}`, { method: 'DELETE' });
  if (data !== null) return true;
  MOCK_CAMERAS = MOCK_CAMERAS.filter(c => c.id !== id);
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Violations API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * NOTE: the real backend's /api/v1/pelanggaran/terbaru only supports
 * ?limit, ?area, ?jenis — offset/camera_id/date_from/date_to have no
 * real equivalent yet. This falls back to mock filtering for those.
 */
export async function getViolations({ limit = 20, offset = 0, camera_id, location, class_name, date_from, date_to } = {}) {
  if (!offset && !date_from && !date_to) {
    // camera_id narrows an already-real-backed result, so pull a wider pool
    // before filtering down — otherwise a camera's own violations can fall
    // outside the most-recent-`limit` window across ALL cameras and this
    // would wrongly look empty.
    const grouped = await getRecentViolations(camera_id ? Math.max(limit * 5, 100) : limit);
    let filtered = grouped;
    if (camera_id) filtered = filtered.filter(v => v.camera_id === camera_id);
    if (location && location !== 'Semua') filtered = filtered.filter(v => v.location === location);
    if (class_name) filtered = filtered.filter(v => v.missing_apd.includes(class_name));
    if (filtered.length) return { items: filtered.slice(0, limit), total: filtered.length };
  }

  let filtered = [...MOCK_VIOLATIONS];
  if (camera_id)  filtered = filtered.filter(v => v.camera_id === camera_id);
  if (location && location !== 'Semua') filtered = filtered.filter(v => v.location === location);
  if (class_name) filtered = filtered.filter(v => v.missing_apd.includes(class_name));
  return { items: filtered.slice(offset, offset + limit), total: filtered.length };
}

export async function getRecentViolations(limit = 15) {
  const raw = await apiFetch(`/api/v1/pelanggaran/terbaru?limit=${limit}`);
  if (!raw) return [...MOCK_VIOLATIONS].slice(0, limit);

  // Real DB stores ONE ROW PER missing-APD class per event — collapse
  // rows sharing camera + timestamp into one event with a missing_apd array.
  const grouped = {};
  const order = [];
  for (const row of raw) {
    const key = `${row.id_kamera}__${row.waktu_kejadian}`;
    if (!(key in grouped)) {
      grouped[key] = {
        id: row.id_pelanggaran,
        camera_id: row.id_kamera,
        camera_name: row.nama_kamera,
        location: row.lokasi_area,
        timestamp: row.waktu_kejadian,
        missing_apd: [],
        snapshot_path: row.foto_bukti ? `/static/${row.foto_bukti}` : null,
        confidence: null,
      };
      order.push(key);
    }
    // Real DB logs one row per person-per-violation, so the same class can
    // appear twice for one event (e.g. two workers both missing a wearpack
    // at the same timestamp) — dedupe so it doesn't render as a duplicate badge.
    const translated = translateViolationType(row.jenis_pelanggaran);
    if (!grouped[key].missing_apd.includes(translated)) grouped[key].missing_apd.push(translated);
  }
  return order.map((k) => grouped[k]).slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// Analytics API
// ─────────────────────────────────────────────────────────────────────────────

export async function getAnalytics({ location } = {}) {
  const params = location && location !== 'Semua' ? `?area=${encodeURIComponent(location)}` : '';
  const raw = await apiFetch(`/api/v1/statistik/jenis${params}`);
  if (!raw) return _deriveAnalytics(location);
  return raw.map((r) => ({
    class_name: translateViolationType(r.jenis),
    count: r.jumlah,
  }));
}

export async function getCameraRecap() {
  const raw = await apiFetch('/api/v1/statistik/kamera');
  if (!raw) return _deriveCameraRecap();
  return raw.map((r) => ({
    camera_id: r.id_kamera,
    name: r.nama_kamera,
    location: r.lokasi_area,
    status: 'online', // no heartbeat signal yet — see INTEGRATION.md
    total_violations: r.jumlah,
  }));
}

// ─────────────────────────────────────────────────────────────────────────────
// System Health — no /health route exists on the real backend yet.
// Approximated from /api/v1/kpis; several fields are unavailable.
// ─────────────────────────────────────────────────────────────────────────────

export async function getSystemHealth() {
  const raw = await apiFetch('/api/v1/kpis');
  if (!raw) {
    return {
      status: 'demo_mode',
      jetson_latency_ms: 28 + Math.floor(Math.random() * 10),
      cameras_online: 5,
      cameras_total: 6,
      uptime_seconds: 86400,
    };
  }
  return {
    status: 'healthy',
    jetson_latency_ms: null,   // not available — no heartbeat table yet
    cameras_online: raw.total_kamera,
    cameras_total: raw.total_kamera,
    uptime_seconds: null,      // not available yet
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Export
// ─────────────────────────────────────────────────────────────────────────────

export function exportToCsv(violations, filename = 'laporan_pelanggaran_apd.csv') {
  const headers = ['ID', 'Timestamp', 'Kamera ID', 'Nama Kamera', 'Lokasi', 'APD Hilang (EN)', 'Confidence'];
  const rows = violations.map(v => [
    v.id,
    new Date(v.timestamp).toLocaleString('id-ID'),
    v.camera_id,
    v.camera_name,
    v.location,
    v.missing_apd.join('; '),
    v.confidence,
  ]);
  const csv = [headers, ...rows].map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}