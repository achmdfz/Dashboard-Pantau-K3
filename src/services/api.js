/**
 * API Service Layer
 * Target: http://192.168.2.115:8000 (FastAPI / PostgreSQL on PLN LAN)
 *
 * DATA FLOW CLARIFICATION:
 *   The real API returns raw data exactly as stored in the DB.
 *   - class_name fields use the original YOLO English labels (e.g. "no helmet", "no gloves")
 *     These match MASTER_CLASSES in src/constants/masterClasses.js
 *   - Translation to Bahasa Indonesia (e.g. "Tanpa Helm") happens ONLY in the FE display layer
 *     using CLASS_LABELS_ID from masterClasses.js. The DB is never queried in Indonesian.
 *
 * MOCK MODE:
 *   When 192.168.2.115:8000 is unreachable, all data falls back to MOCK_VIOLATIONS as the
 *   single source of truth. Analytics and camera recap are derived from that same dataset
 *   so all numbers are internally consistent.
 */

const BASE_URL = 'http://192.168.2.115:8000';
const TIMEOUT_MS = 4000;

/** Return Authorization header if a JWT is stored in localStorage. */
function getAuthHeaders() {
  try {
    const stored = localStorage.getItem('pln_apd_token');
    if (stored) return { Authorization: `Bearer ${stored}` };
  } catch { /* ignore */ }
  return {};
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
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    console.warn(`[API] ${path} unreachable — using mock data:`, err.message);
    return null;
  }
}

/**
 * Fetch a violation snapshot image from the authenticated /snapshots/ endpoint.
 * Returns an object URL (string) suitable for use as <img src>, or null on failure.
 * The caller is responsible for calling URL.revokeObjectURL() when done.
 *
 * @param {string|null} snapshotPath - value of violation.snapshot_path from the API
 *   e.g. "/snapshots/CAM-001_no_helmet_1722845012345.jpg"
 */
export async function fetchSnapshotBlob(snapshotPath) {
  if (!snapshotPath) return null;
  // Extract filename from path
  const filename = snapshotPath.split('/').pop();
  if (!filename) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}/snapshots/${encodeURIComponent(filename)}`, {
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
// MOCK DATA — single source of truth: MOCK_VIOLATIONS
// Analytics and recap are DERIVED from MOCK_VIOLATIONS so all counts match.
// Class names use English YOLO labels, matching what the real DB stores.
// ─────────────────────────────────────────────────────────────────────────────

const VIOLATION_TYPES = ['no helmet', 'no glasses', 'no boots', 'no gloves', 'no wearpack'];

// Mutable so add/delete operations work in mock mode
let MOCK_CAMERAS = [
  { id: 'CAM-001', name: 'Boiler Unit 1',     location: 'Boiler',        rtsp: 'rtsp://192.168.2.100:554/stream1', status: 'online',    fps: 24, latency_ms: 28 },
  { id: 'CAM-002', name: 'Boiler Unit 2',     location: 'Boiler',        rtsp: 'rtsp://192.168.2.101:554/stream1', status: 'violation', fps: 22, latency_ms: 31 },
  { id: 'CAM-003', name: 'Coal Handling 1',   location: 'Coal Handling', rtsp: 'rtsp://192.168.2.102:554/stream1', status: 'online',    fps: 25, latency_ms: 26 },
  { id: 'CAM-004', name: 'Turbin Hall A',     location: 'Turbin',        rtsp: 'rtsp://192.168.2.103:554/stream1', status: 'violation', fps: 23, latency_ms: 35 },
  { id: 'CAM-005', name: 'Switchyard Gate',   location: 'Switchyard',    rtsp: 'rtsp://192.168.2.104:554/stream1', status: 'online',    fps: 24, latency_ms: 29 },
  { id: 'CAM-006', name: 'Control Room Exit', location: 'Control Room',  rtsp: 'rtsp://192.168.2.105:554/stream1', status: 'offline',   fps: 0,  latency_ms: null },
];

function _randomViolation(index) {
  const cam = MOCK_CAMERAS[Math.floor(Math.random() * 5)]; // exclude offline cam
  const missing = VIOLATION_TYPES.filter(() => Math.random() > 0.55).slice(0, 3);
  if (missing.length === 0) missing.push(VIOLATION_TYPES[Math.floor(Math.random() * VIOLATION_TYPES.length)]);
  const minsAgo = index * 3 + Math.floor(Math.random() * 4);
  return {
    id: 1000 + index,
    camera_id:   cam.id,
    camera_name: cam.name,
    location:    cam.location,
    timestamp:   new Date(Date.now() - minsAgo * 60000).toISOString(),
    // English class names — exactly as the real DB/YOLO output
    missing_apd: missing,
    snapshot_path: null,
    confidence: +(0.75 + Math.random() * 0.22).toFixed(2),
  };
}

// Single violation dataset — generated once at module load
const MOCK_VIOLATIONS = Object.freeze(Array.from({ length: 40 }, (_, i) => _randomViolation(i)));

/**
 * Derive APD-class violation counts from MOCK_VIOLATIONS.
 * Optionally filtered by area location.
 * Returns the same shape as the real API: [{ class_name, count }]
 */
function _deriveAnalytics(location) {
  const source = location && location !== 'Semua'
    ? MOCK_VIOLATIONS.filter(v => v.location === location)
    : MOCK_VIOLATIONS;

  const counts = Object.fromEntries(VIOLATION_TYPES.map(t => [t, 0]));
  source.forEach(v => v.missing_apd.forEach(cls => { if (cls in counts) counts[cls]++; }));
  return VIOLATION_TYPES.map(cls => ({ class_name: cls, count: counts[cls] }));
}

/**
 * Derive per-camera violation totals from MOCK_VIOLATIONS.
 * Returns the same shape as the real API: [{ camera_id, name, location, status, total_violations }]
 */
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
  const data = await apiFetch('/cameras');
  return data ?? MOCK_CAMERAS;
}

export async function getCameraById(id) {
  const data = await apiFetch(`/cameras/${id}`);
  return data ?? MOCK_CAMERAS.find(c => c.id === id) ?? null;
}

export async function updateCamera(id, payload) {
  const data = await apiFetch(`/cameras/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  return data ?? { ...MOCK_CAMERAS.find(c => c.id === id), ...payload };
}

export async function updateCameraRules(id, rules) {
  const data = await apiFetch(`/cameras/${id}/rules`, {
    method: 'PUT',
    body: JSON.stringify({ required_classes: rules }),
  });
  return data ?? { camera_id: id, required_classes: rules };
}

/**
 * @param {string} id
 * @param {{ roiPolygon: [number, number][], roiActive: boolean, frameWidth: number, frameHeight: number }} roi
 */
export async function updateCameraRoi(id, { roiPolygon, roiActive, frameWidth, frameHeight }) {
  const body = {
    roi_polygon: roiPolygon,
    roi_active: roiActive,
    frame_width: frameWidth,
    frame_height: frameHeight,
  };
  const data = await apiFetch(`/cameras/${id}/roi`, { method: 'PUT', body: JSON.stringify(body) });
  return data ?? { camera_id: id, ...body };
}

export async function addCamera(payload) {
  const data = await apiFetch('/cameras', { method: 'POST', body: JSON.stringify(payload) });
  if (data) return data;
  // Mock: auto-assign ID if not provided, add to in-memory list
  const next = payload.id?.trim() || `CAM-${String(MOCK_CAMERAS.length + 1).padStart(3, '0')}`;
  const newCam = {
    id:         next,
    name:       payload.name       ?? 'Kamera Baru',
    location:   payload.location   ?? 'Boiler',
    rtsp:       payload.rtsp       ?? `rtsp://192.168.2.${100 + MOCK_CAMERAS.length}:554/stream1`,
    status:     'online',
    fps:        0,
    latency_ms: null,
  };
  MOCK_CAMERAS = [...MOCK_CAMERAS, newCam];
  return newCam;
}

export async function deleteCamera(id) {
  const data = await apiFetch(`/cameras/${id}`, { method: 'DELETE' });
  if (data !== null) return true; // real API returned something
  MOCK_CAMERAS = MOCK_CAMERAS.filter(c => c.id !== id);
  return true;
}

// ─────────────────────────────────────────────────────────────────────────────
// Violations API
// ─────────────────────────────────────────────────────────────────────────────

export async function getViolations({ limit = 20, offset = 0, camera_id, location, class_name, date_from, date_to } = {}) {
  const params = new URLSearchParams();
  if (limit)      params.set('limit', limit);
  if (offset)     params.set('offset', offset);
  if (camera_id)  params.set('camera_id', camera_id);
  if (location)   params.set('location', location);
  if (class_name) params.set('class_name', class_name);
  if (date_from)  params.set('date_from', date_from);
  if (date_to)    params.set('date_to', date_to);

  const data = await apiFetch(`/violations?${params}`);
  if (data) return data;

  // Mock filtering — all from the same MOCK_VIOLATIONS dataset
  let filtered = [...MOCK_VIOLATIONS];
  if (camera_id)  filtered = filtered.filter(v => v.camera_id === camera_id);
  if (location && location !== 'Semua') filtered = filtered.filter(v => v.location === location);
  if (class_name) filtered = filtered.filter(v => v.missing_apd.includes(class_name));
  return { items: filtered.slice(offset, offset + limit), total: filtered.length };
}

export async function getRecentViolations(limit = 15) {
  const data = await apiFetch(`/violations/recent?limit=${limit}`);
  return data ?? [...MOCK_VIOLATIONS].slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// Analytics API — derived from same MOCK_VIOLATIONS so numbers are consistent
// ─────────────────────────────────────────────────────────────────────────────

export async function getAnalytics({ location } = {}) {
  const params = location && location !== 'Semua' ? `?location=${encodeURIComponent(location)}` : '';
  const data = await apiFetch(`/analytics/violations-by-class${params}`);
  return data ?? _deriveAnalytics(location);
}

export async function getCameraRecap() {
  const data = await apiFetch('/analytics/cameras-recap');
  return data ?? _deriveCameraRecap();
}

// ─────────────────────────────────────────────────────────────────────────────
// System Health
// ─────────────────────────────────────────────────────────────────────────────

export async function getSystemHealth() {
  const data = await apiFetch('/health');
  return data ?? {
    status:           'demo_mode',
    jetson_latency_ms: 28 + Math.floor(Math.random() * 10),
    cameras_online:   5,
    cameras_total:    6,
    uptime_seconds:   86400,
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
