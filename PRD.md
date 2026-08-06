# 📋 Product Requirement Document (PRD)

## **Sistem Monitoring & Logging Kelengkapan APD Real-Time**
**PT PLN Indonesia Power UBP Semarang**[cite: 3]

---

### **1. System Overview & Objective**
Sistem ini dirancang untuk mendigitalisasi dan mengotomatisasi pengawasan Keselamatan dan Kesehatan Kerja (K3 / HSE) di **PT PLN Indonesia Power UBP Semarang**[cite: 3]. 

Sistem memanfaatkan model **YOLOv8** pada edge device **Nvidia Jetson Orin Nano** untuk memproses *live video stream* secara lokal. Metadata hasil deteksi (timestamp, ID kamera, daftar APD terdeteksi/hilang, dan *file path snapshot*) dikirim ke basis data server pusat (**192.168.2.115:8000**), sedangkan *stream video* dikirim langsung ke browser via WebRTC/HLS tanpa disimpan ke basis data.

---

### **2. Target Stack & Environment**
* **Frontend Framework**: React.js (Vite) + React Router v6
* **Styling & UI**: Tailwind CSS (Native Dark Mode, Glassmorphic cards)
* **Icons & Charts**: `lucide-react`, `recharts`
* **Edge Hardware**: Nvidia Jetson Orin Nano (YOLOv8 Edge Inference)
* **Backend API & DB IP**: `http://192.168.2.115:8000` (FastAPI / PostgreSQL)

---

### **3. Brand Identity & Color Palette**
Dashboard menggunakan **PLN Corporate Identity Palette** yang disesuaikan untuk ruang kendali (control room) 24/7[cite: 3]:

* **Base Surface (Dark Mode Default)**: `#0B0F19` / `bg-slate-950` (Ultra dark slate neutral)
* **Card Container**: `#0F172A` / `bg-slate-900/90 border-slate-800`
* **PLN Electric Cyan (Primary Accent)**: `#00A3E0` / `#38BDF8` (`text-sky-400`, focus outlines, camera IDs)
* **PLN Lightning Gold (Secondary Accent)**: `#FFC72C` / `#FBBF24` (`text-amber-400`, status warnings)
* **K3 Danger Red (Violation)**: `#F43F5E` / `bg-rose-500/10 text-rose-400 border-rose-500/40`
* **K3 Success Green (Compliant/Online)**: `#10B981` / `bg-emerald-500/10 text-emerald-400`

---

### **4. Master Classes & Role-Based Access Control (RBAC)**

#### **4.1. Master Object Classes (`src/constants/masterClasses.js`)**
```javascript
export const MASTER_CLASSES = [
  "person",
  "helmet",
  "glasses",
  "boots",
  "gloves",
  "wearpack",
  "no helmet",
  "no glasses",
  "no boots",
  "no gloves",
  "no wearpack"
];