# Product Requirements — PANTAU APD

## Objective

Provide a real-time dashboard for monitoring personal protective equipment (APD) compliance at PT PLN Indonesia Power UBP Semarang.

## Current system boundary

This repository owns:

- React/Vite dashboard
- Camera MJPEG and snapshot proxy
- Translation between backend APD fields and dashboard view models

The live backend, database, detection model, and Jetson inference service are maintained separately.

## Core capabilities

- Display live camera feeds and camera details
- Show recent APD violations with snapshots and confidence scores
- Filter and export violation reports
- Display violation analytics and per-camera recap
- Configure cameras, required APD, ROI, and AI status for authorized users
- Support dark and light themes

## Configuration

- `VITE_API_BASE_URL` — live backend base URL
- `VITE_STREAM_URL` — local camera-stream proxy URL

No deployment-specific IP address should be embedded in application components.

## APD violation classes

- no helmet
- no glasses
- no boots
- no gloves
- no wearpack

The Indonesian display labels are maintained in `src/constants/masterClasses.js`.

## Access control

- Authentication is performed by the live backend.
- The frontend requires a non-expired JWT session.
- Backend authorization remains mandatory for every protected mutation; frontend role checks are presentation controls only.
