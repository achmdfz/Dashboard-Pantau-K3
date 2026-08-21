import { API_BASE_URL, STREAM_BASE_URL } from '../config';

const DEFAULT_FRAME_WIDTH = 1920;
const DEFAULT_FRAME_HEIGHT = 1080;

const TIMEOUT_MS = 5000;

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
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...getAuthHeaders(),
        ...options.headers,
      },
    });
    clearTimeout(timer);
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[API] ${options.method || 'GET'} ${path} (${res.status}):`, errText);
      return null;
    }
    if (res.status === 204) return { success: true };
    const text = await res.text();
    if (!text || !text.trim()) return { success: true };
    try { return JSON.parse(text); } catch { return { success: true, text }; }
  } catch (err) {
    clearTimeout(timer);
    console.warn(`[API] ${path} gagal — ${err.message}`);
    return null;
  }
}

// ─── Translation layer ─────────────────────────────────────────────────────
// Legacy backend returns Indonesian. Translate to English here so components
// stay unchanged.

const JENIS_TO_EN = {
  'tidak memakai helm': 'no helmet',
  'tidak memakai kacamata safety': 'no glasses',
  'tidak memakai sepatu safety': 'no boots',
  'tidak memakai sarung tangan safety': 'no gloves',
  'tidak memakai wearpack': 'no wearpack',
};
const EN_LABELS = new Set(Object.values(JENIS_TO_EN));

function toEnViolation(raw) {
  const key = (raw || '').trim().toLowerCase();
  if (EN_LABELS.has(key)) return key;
  return JENIS_TO_EN[key] ?? raw;
}

const APD_KEY_TO_EN = {
  helm: 'no helmet',
  safetyglass: 'no glasses',
  glasses: 'no glasses',
  safetyboots: 'no boots',
  seaftyboots: 'no boots',
  safetygloves: 'no gloves',
  wearpack: 'no wearpack',
};
const EN_TO_APD = {
  'no helmet': 'helm',
  'no glasses': 'safetyglass',
  'no boots': 'safetyboots',
  'no gloves': 'safetygloves',
  'no wearpack': 'wearpack',
};

function parseApd(apdWajibStr) {
  if (!apdWajibStr) return [];
  return apdWajibStr.split(',')
    .map(k => APD_KEY_TO_EN[k.trim().toLowerCase()])
    .filter(Boolean);
}

const LOC_MAP = {
  'area boiler': 'Boiler',
  'coal yard': 'Coal Handling',
  'gardu induk': 'Switchyard',
  'ruang turbin': 'Turbin',
  'gudang': 'Gudang',
  'workshop': 'Workshop',
  'main gate / pintu masuk area kerja': 'Gerbang Masuk',
  'main gate / pintu keluar area kerja': 'Gerbang Keluar',
};
function toLoc(raw) { return LOC_MAP[(raw || '').trim().toLowerCase()] ?? raw; }

const WIB = 7 * 60 * 60 * 1000;
function parseWibTimestamp(raw) {
  // Legacy stores naive WIB (UTC+7) strings: "YYYY-MM-DD HH:MM:SS"
  try {
    const d = new Date(raw.replace(' ', 'T') + '+07:00');
    return isNaN(d) ? raw : d.toISOString();
  } catch { return raw; }
}

function normalizeConfidence(row) {
  const raw = row?.confidence ?? row?.confidence_score ?? row?.skor_confidence ?? row?.akurasi;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  const normalized = value > 1 && value <= 100 ? value / 100 : value;
  return normalized >= 0 && normalized <= 1 ? normalized : null;
}

export function resolveSnapshotUrl(rawUrl) {
  if (!rawUrl) return null;
  const str = String(rawUrl).trim();
  if (!str) return null;
  const match = str.match(/(\/(?:snapshots|static)\/.*)/i);
  if (match) return `${API_BASE_URL}${match[1]}`;
  if (str.startsWith('http')) return str;
  return `${API_BASE_URL}${str.startsWith('/') ? '' : '/'}${str}`;
}

export async function fetchSnapshotBlob(snapshotPath) {
  if (!snapshotPath) return null;
  const filename = snapshotPath.split('/').pop();
  if (!filename) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/static/${encodeURIComponent(filename)}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return URL.createObjectURL(await res.blob());
  } catch { clearTimeout(timer); return null; }
}

// ─── Camera API ────────────────────────────────────────────────────────────

export async function getCameras() {
  const raw = await apiFetch('/api/v1/kamera');
  if (!raw || !Array.isArray(raw)) return [];
  return raw.map(k => ({
    id: k.id_kamera,
    name: k.nama_kamera,
    location: toLoc(k.lokasi_area),
    rtsp: k.rtsp_url ?? null,
    snapshot_url: resolveSnapshotUrl(k.snapshot_url),
    status: 'online',
    fps: null,
    latency_ms: null,
    required_classes: parseApd(k.apd_wajib),
    roi_enabled: k.roi_enabled ?? k.is_active ?? false,
    roi_points: k.roi_points ?? k.roi_polygon ?? [],
    is_ai_active: k.is_ai_active ?? k.is_active ?? true,
    schedule: k.schedule ?? k.ai_schedule ?? null,
  }));
}

export async function getCameraById(id) {
  const cams = await getCameras();
  return cams.find(c => c.id === id) ?? null;
}

// Returns the absolute URL of the live MJPEG stream for a camera — bind to
// <img src> directly. Browser will keep reloading the multipart response,
// yielding ~30fps with no JS dep. Returns null if id is missing.
export function getCameraStreamUrl(id) {
  if (!id) return null;
  return `${STREAM_BASE_URL}/stream/${encodeURIComponent(id)}`;
}

export async function updateCamera(id, payload) {
  const data = await apiFetch(`/api/v1/kamera/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      id_kamera: id,
      nama_kamera: payload.name,
      lokasi_area: payload.location,
      rtsp_url: payload.rtsp ?? null,
    }),
  });
  return data ?? null;
}

export async function updateCameraRules(id, rules) {
  const apd_wajib = rules.map(r => EN_TO_APD[r]).filter(Boolean).join(',');
  let data = await apiFetch(`/api/v1/kamera/${id}/apd`, {
    method: 'PATCH',
    body: JSON.stringify({ apd_wajib }),
  });
  if (!data) {
    data = await apiFetch(`/api/v1/kamera/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ apd_wajib }),
    });
  }
  return data ?? { camera_id: id, required_classes: rules };
}

export async function updateCameraRoi(id, { roiEnabled, roiPoints, frameWidth, frameHeight }) {
  // Normalize: ensure [[x,y]] format (convert {x,y} objects just in case)
  const polygon = (roiPoints || []).map(pt =>
    Array.isArray(pt) ? [Math.round(pt[0]), Math.round(pt[1])] : [Math.round(pt.x), Math.round(pt.y)]
  );

  // Send all field-name variants supported by the backend ROI schema:
  // The current schema uses roi_enabled (bool), roi_polygon (List[Any]),
  // frame_width (Optional[int]), frame_height (Optional[int])
  const roiPayload = {
    roi_polygon:  polygon,
    roi_enabled:  Boolean(roiEnabled),
    is_active:    Boolean(roiEnabled),   // alias
    roi_active:   Boolean(roiEnabled),   // alias
    frame_width:  Number(frameWidth  || DEFAULT_FRAME_WIDTH),
    frame_height: Number(frameHeight || DEFAULT_FRAME_HEIGHT),
  };

  // Try POST (create) first, then PUT (update)
  let res = await apiFetch(`/api/v1/kamera/${id}/roi`, {
    method: 'POST',
    body: JSON.stringify(roiPayload),
  });
  if (!res) {
    res = await apiFetch(`/api/v1/kamera/${id}/roi`, {
      method: 'PUT',
      body: JSON.stringify(roiPayload),
    });
  }
  return res ?? { camera_id: id, roi_active: roiEnabled, roi_polygon: polygon };
}


export async function addCamera(payload) {
  const apd = Array.isArray(payload.apd_wajib)
    ? payload.apd_wajib.map(r => EN_TO_APD[r]).filter(Boolean).join(',')
    : (payload.apd_wajib ?? 'helm,wearpack,safetyboots');
  const data = await apiFetch('/api/v1/kamera', {
    method: 'POST',
    body: JSON.stringify({
      id_kamera: payload.id,
      nama_kamera: payload.name,
      lokasi_area: payload.location,
      apd_wajib: apd,
      rtsp_url: payload.rtsp || null,
    }),
  });
  return data ?? null;
}

export async function deleteCamera(id) {
  await apiFetch(`/api/v1/kamera/${id}`, { method: 'DELETE' });
  return true;
}

// ─── AI Status Toggle ──────────────────────────────────────────────────────

export async function toggleCameraAiStatus(id, isActive) {
  // Try the deployed backend endpoint format first.
  let res = await apiFetch(`/api/v1/kamera/${id}/status`, {
    method: 'PUT',
    body: JSON.stringify({ is_active: isActive }),
  });
  // Fallback to local backend endpoint
  if (!res) {
    res = await apiFetch(`/cameras/${id}/ai-status`, {
      method: 'PUT',
      body: JSON.stringify({ is_active: isActive }),
    });
  }
  return res ?? { camera_id: id, is_ai_active: isActive };
}

// ─── AI Schedule ───────────────────────────────────────────────────────────

export async function updateCameraSchedule(id, scheduleData) {
  // Try the deployed backend endpoint first.
  let res = await apiFetch(`/api/v1/kamera/${id}/schedule`, {
    method: 'PUT',
    body: JSON.stringify(scheduleData),
  });
  // Fallback to local backend
  if (!res) {
    res = await apiFetch(`/cameras/${id}/schedule`, {
      method: 'PUT',
      body: JSON.stringify(scheduleData),
    });
  }
  return res ?? { camera_id: id, schedule: scheduleData };
}

// ─── ROI Delete ────────────────────────────────────────────────────────────

export async function deleteCameraRoi(id) {
  let res = await apiFetch(`/cameras/${id}/roi`, { method: 'DELETE' });
  if (!res) {
    // Fallback: send empty ROI via update
    res = await updateCameraRoi(id, {
      roiEnabled: false,
      roiPoints: [],
      frameWidth: 1920,
      frameHeight: 1080,
    });
  }
  return res;
}

// ─── Violations API ────────────────────────────────────────────────────────

export async function getRecentViolations(limit = 15) {
  const raw = await apiFetch(`/api/v1/pelanggaran/terbaru?limit=${limit}`);
  if (!raw || !Array.isArray(raw)) return [];

  // Group by camera+timestamp so multiple APD violations in one event merge
  const grouped = {};
  const order = [];
  for (const row of raw) {
    const key = `${row.id_kamera}__${row.waktu_kejadian}`;
    if (!(key in grouped)) {
      grouped[key] = {
        id: row.id_pelanggaran,
        camera_id: row.id_kamera,
        camera_name: row.nama_kamera,
        location: toLoc(row.lokasi_area),
        timestamp: parseWibTimestamp(row.waktu_kejadian),
        missing_apd: [],
        snapshot_path: row.url_foto ?? (row.foto_bukti ? `/static/${row.foto_bukti}` : null),
        confidence: normalizeConfidence(row),
      };
      order.push(key);
    }
    const label = toEnViolation(row.jenis_pelanggaran);
    if (!grouped[key].missing_apd.includes(label)) grouped[key].missing_apd.push(label);
    const rowConfidence = normalizeConfidence(row);
    if (rowConfidence != null) {
      grouped[key].confidence = grouped[key].confidence == null
        ? rowConfidence
        : Math.max(grouped[key].confidence, rowConfidence);
    }
  }
  return order.map(k => grouped[k]);
}

export async function getViolations({
  limit = 20, offset = 0,
  camera_id, location, class_name, date_from, date_to,
} = {}) {
  const all = await getRecentViolations(Math.max(limit * 5, 200));
  let filtered = all;
  if (camera_id) filtered = filtered.filter(v => v.camera_id === camera_id);
  if (location && location !== 'Semua') filtered = filtered.filter(v => v.location === location);
  if (class_name) filtered = filtered.filter(v => v.missing_apd.includes(class_name));
  if (date_from) {
    const df = new Date(date_from);
    filtered = filtered.filter(v => new Date(v.timestamp) >= df);
  }
  if (date_to) {
    const dt = new Date(date_to);
    filtered = filtered.filter(v => new Date(v.timestamp) <= dt);
  }
  return { items: filtered.slice(offset, offset + limit), total: filtered.length };
}

// ─── Analytics API ─────────────────────────────────────────────────────────

export async function getAnalytics({ location } = {}) {
  const params = location && location !== 'Semua' ? `?area=${encodeURIComponent(location)}` : '';
  const raw = await apiFetch(`/api/v1/statistik/jenis${params}`);
  if (!raw || !Array.isArray(raw)) return [];
  return raw.map(r => ({
    class_name: toEnViolation(r.jenis) || r.jenis,
    count: r.jumlah,
  }));
}

export async function getCameraRecap() {
  const raw = await apiFetch('/api/v1/statistik/kamera');
  if (!raw || !Array.isArray(raw)) return [];
  return raw.map(r => ({
    camera_id: r.id_kamera,
    name: r.nama_kamera,
    location: toLoc(r.lokasi_area),
    status: 'online',
    total_violations: r.jumlah,
  }));
}

// ─── System Health ──────────────────────────────────────────────────────────

export async function getSystemHealth() {
  const startedAt = performance.now();
  const raw = await apiFetch('/api/v1/kpis');
  const requestLatencyMs = Math.max(0, Math.round(performance.now() - startedAt));
  if (!raw) {
    return { status: 'error', jetson_latency_ms: null, cameras_online: 0, cameras_total: 0, uptime_seconds: 0 };
  }
  return {
    status: 'healthy',
    // Current Jetson API does not expose processing latency in /kpis. Use the
    // observed API round-trip until that metric is added, instead of a dash.
    jetson_latency_ms: raw.jetson_latency_ms ?? raw.latency_ms ?? requestLatencyMs,
    cameras_online: raw.total_kamera ?? raw.cameras_online ?? 0,
    cameras_total: raw.total_kamera ?? raw.cameras_total ?? 0,
    uptime_seconds: raw.uptime_seconds ?? 0,
  };
}

// ─── Export CSV ─────────────────────────────────────────────────────────────

export function exportToCsv(violations, filename = 'laporan_pelanggaran_apd.csv') {
  const headers = [
    'ID', 'Waktu Kejadian', 'Kamera ID', 'Nama Kamera', 'Lokasi',
    'APD Hilang (EN)', 'Confidence', 'Bukti Foto (URL)',
    'Hyperlink Excel', 'Nama File Foto', 'Hyperlink Lokal (Foto)',
  ];
  const formatDate = (isoStr) => {
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr;
      const pad = n => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    } catch { return isoStr; }
  };
  const rows = violations.map(v => {
    const photoUrl = v.snapshot_path
      ? (v.snapshot_path.startsWith('http') ? v.snapshot_path : `${API_BASE_URL}${v.snapshot_path}`)
      : '';
    const hyperlink = photoUrl ? `=HYPERLINK("${photoUrl}"; "Lihat Foto")` : '-';
    const photoFilename = v.snapshot_path ? v.snapshot_path.split('/').pop() : '-';
    const localPath = photoFilename !== '-' ? `foto_bukti\\${photoFilename}` : '-';
    const localHyperlink = photoFilename !== '-' ? `=HYPERLINK("${localPath}"; "Buka File")` : '-';
    return [
      v.id, formatDate(v.timestamp), v.camera_id, v.camera_name, v.location,
      (v.missing_apd ?? []).join('; '), v.confidence != null ? `${Math.round(v.confidence * 100)}%` : '-',
      photoUrl || '-', hyperlink, photoFilename, localHyperlink,
    ];
  });
  const csvLines = [
    'sep=;',
    headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(';'),
    ...rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')),
  ];
  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
