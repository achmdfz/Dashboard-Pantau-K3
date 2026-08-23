# PANTAU APD Dashboard

React dashboard for real-time APD/PPE monitoring at PT PLN Indonesia Power UBP Semarang.

## Architecture

- `src/` — React/Vite dashboard
- `stream_server.py` — local RTSP-to-MJPEG and snapshot proxy
- Live backend — configured with `VITE_API_BASE_URL`

The backend and Jetson inference services are maintained separately. This repository contains only the dashboard and its local camera-stream proxy.

## Configuration

Copy `.env.example` to `.env` and update the values:

```env
VITE_API_BASE_URL=http://10.42.0.251:8000
VITE_STREAM_URL=http://localhost:8080
```

Both the React application and `stream_server.py` read `VITE_API_BASE_URL`, so the backend address is configured in one place.

## Development

```bash
npm install
python -m pip install -r requirements.txt
npm run stream
npm run dev
```

The dashboard runs on port `3000` and the stream proxy on port `8080` by default.

## Production build

```bash
npm run build
npm run preview
```

The generated `dist/` directory is intentionally excluded from Git.
