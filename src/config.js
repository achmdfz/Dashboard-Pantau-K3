const DEFAULT_API_URL = 'http://10.42.0.251:8000';

export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || DEFAULT_API_URL
).replace(/\/$/, '');

export const STREAM_BASE_URL = (
  import.meta.env.VITE_STREAM_URL ||
  (typeof window !== 'undefined' ? `http://${window.location.hostname}:8080` : 'http://localhost:8080')
).replace(/\/$/, '');
