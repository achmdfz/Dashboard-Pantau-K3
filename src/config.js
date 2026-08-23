export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || ''
).replace(/\/$/, '');

export const STREAM_BASE_URL = (
  import.meta.env.VITE_STREAM_URL ||
  (typeof window !== 'undefined' ? `http://${window.location.hostname}:8080` : 'http://localhost:8080')
).replace(/\/$/, '');
