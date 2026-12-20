# FoodBridge AI

**Sistem Redistribusi Surplus Makanan MBG Berbasis GIS & AI Matching**

Demo end-to-end: input surplus makanan dari dapur MBG → filter kelayakan → (LAYAK) AI matching ke panti asuhan terdekat/prioritas → (TIDAK LAYAK) otomatis diarahkan ke TPS terdekat → seluruh riwayat tercatat di `distribution_logs`.

## Stack
- **Backend:** Python FastAPI (`backend/`)
- **AI module:** `ai_module/` (`check_food_eligibility`, `match_food_to_recipient`, Haversine)
- **Database:** SQLite (file `backend/foodbridge.db`, auto-seed saat start)
- **Frontend:** React + Vite + Leaflet (`frontend/`)
- **GIS:** Haversine (backend) + Leaflet/OSM (peta marker MBG/Panti/TPS)

## Struktur Proyek
```text
foodbridge-ai/
  ai_module/
    eligibility.py      # check_food_eligibility()
    matching.py         # match_food_to_recipient() (top-3, weighted scoring)
    geo.py              # haversine_km(), nearest
  backend/
    main.py             # FastAPI app + CORS
    db.py               # SQLite schema + seed
    schemas.py          # Pydantic models
    routers/
      donors.py         # MBG donors
      recipients.py     # CRUD panti asuhan
      tps.py            # CRUD TPS + /tps/nearest
      surplus.py        # input surplus + orchestrator /process
      surplus_actions.py# /match, /approve, /dispose, update status
      logs.py           # distribution logs + /dashboard
  frontend/             # React + Leaflet dashboard
  tests/
    test_eligibility.py
    test_matching.py
  requirements.txt
  README.md
```

## Skema Database
Tabel: `users`, `mbg_donors`, `food_surplus`, `recipients`, `tps_locations`, `pending_matching`, `distribution_logs`.

Seed otomatis (saat DB kosong):
- 3 MBG: MBG Madiun Kota, MBG Kartoharjo, MBG Taman
- 5 panti: Bina Kasih, Nur Hidayah, Al-Ikhlas, Harapan, Anak Mandiri (kapasitas & kebutuhan)
- 3 TPS: Winongo, Klegen, Manisrejo

## Cara Menjalankan (Lokal)

### 1) Backend (FastAPI)
```bash
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app --reload --port 8000
```
- API: http://localhost:8000
- Swagger docs: http://localhost:8000/docs

### 2) Frontend (React)
```bash
cd frontend
npm install
npm run dev
```
- UI: http://localhost:5173 (proxy `/api` -> `localhost:8000`)

## Deploy (Production)

### Opsi Vercel (direkomendasikan)
Demo live: https://foodbridge-ai-azure.vercel.app

Repo ini sudah punya `vercel.json` + `api/index.py`:
- Frontend static di-build otomatis (`frontend/dist`)
- API FastAPI jalan sebagai serverless function di `/api/*`
- SQLite memakai `/tmp/foodbridge.db` pada Vercel (ephemeral; cocok demo. Untuk produksi permanen, ganti ke database eksternal).

Import repo ke Vercel ? Framework **Vite** ? root `frontend` atau biarkan default dengan `vercel.json` ? Deploy.

### Opsi Docker / Render (single-service)
Project ini juga bisa di-deploy sebagai **single-service** (FastAPI serve API + hasil build frontend) via Docker.

### Opsi A ? Render (Blueprint, Docker)
1. Push repo ini ke GitHub.
2. Di Render: **New +** ? **Blueprint** ? pilih repo `foodbridge-ai`.
3. Render akan baca `render.yaml` (disk `/data` untuk SQLite, health check `/health`).
4. Setelah deploy, buka URL service. Frontend & API satu origin (`/api/*`).

### Opsi B ? Docker manual (VPS / Railway / Fly.io)
```bash
docker build -t foodbridge-ai .
docker run -p 8000:8000 -v foodbridge_data:/data foodbridge-ai
```
Buka `http://localhost:8000`.

### Konfigurasi env
- `DB_PATH` : path file SQLite (default `backend/foodbridge.db`; di Docker `/data/foodbridge.db`)
- `CORS_ORIGINS` : daftar origin dipisah koma (default `*`)
- `VITE_API_BASE` : base URL API untuk frontend build (default `/api`; set ke `https://api.example.com` jika frontend dipisah)

## Alur End-to-End
1. **Input MBG** — `POST /surplus` (donor, nama, porsi, waktu produksi, expiry, lat/lon opsional).
2. **Proses Redistribusi** — `POST /surplus/{id}/process` memanggil `check_food_eligibility()`.
   - **LAYAK** (porsi > 0 & belum expired): status `READY_TO_MATCH`, masuk `pending_matching`.
   - **TIDAK_LAYAK** (expired / expiry invalid / porsi <= 0): cari TPS terdekat (Haversine), buat record `distribution_logs` (`AWAITING_DISPOSAL`).
3. **AI Matching (LAYAK)** — `GET /surplus/{id}/match?top_n=3` memanggil `match_food_to_recipient()`.
4. **Setujui distribusi** — `POST /surplus/{id}/approve` (pilih panti) → log `IN_TRANSIT`, kurangi need/capacity panti.
5. **Selesaikan pengiriman** — `PATCH /surplus/logs/{log_id}/status` → `DELIVERED`.
6. **Tidak layak** — `POST /surplus/{id}/dispose` konfirmasi buang ke TPS → `DISPOSED_TO_TPS` (tercatat di log).

## AI Matching (Weighted Scoring)
`match_food_to_recipient(food_data, recipients, top_n=3)` menghitung skor total (0..1):

| Parameter | Bobot | Logika |
|---|---:|---|
| Urgensi expiry | 0.35 | makin dekat kedaluwarsa → skor lebih tinggi (prioritas) |
| Jarak (GIS/Haversine) | 0.25 | makin dekat → skor lebih tinggi |
| Kecocokan kebutuhan | 0.25 | porsi menutup kebutuhan panti dengan baik |
| Kapasitas distribusi | 0.15 | panti mampu menampung porsi |

Output: **top-3** rekomendasi + breakdown skor + jarak km.

## Aturan Kelayakan (`check_food_eligibility`)
- `LAYAK`: `portions > 0` dan `expiry_time` valid dan `expiry_time > now`.
- `TIDAK_LAYAK`: sudah kedaluwarsa / expiry kosong-invalid / porsi <= 0. (Alasan dikembalikan di response.)

## API Utama
| Method | Endpoint | Fungsi |
|---|---|---|
| GET/POST | `/donors` | list/tambah MBG donor |
| GET/POST/PATCH/DELETE | `/recipients` | CRUD panti (kapasitas, kebutuhan, lat/lon) |
| GET/POST/PATCH/DELETE | `/tps` | CRUD TPS |
| GET | `/tps/nearest?lat=&lon=` | TPS terdekat (Haversine) |
| POST | `/surplus` | input surplus MBG |
| GET | `/surplus` , `/surplus/pending` | list surplus / antrean layak |
| POST | `/surplus/{id}/process` | cek kelayakan + orchestrator |
| GET | `/surplus/{id}/match` | top-3 rekomendasi panti |
| POST | `/surplus/{id}/approve` | setujui distribusi ke panti |
| POST | `/surplus/{id}/dispose` | konfirmasi buang ke TPS |
| PATCH | `/surplus/logs/{log_id}/status` | update status (IN_TRANSIT/DELIVERED/DISPOSED_TO_TPS) |
| GET | `/logs` | riwayat distribution_logs |
| GET | `/logs/dashboard` | agregat dampak + titik peta |

Dokumentasi interaktif lengkap: `http://localhost:8000/docs`.

## Testing
```bash
cd D:\foodbridge-ai
python -m pytest -q
```
Mencakup unit test untuk `check_food_eligibility()` dan `match_food_to_recipient()` (skor, urutan top-3, expiry, jarak, kapasitas).

## Catatan
- Koordinat seed memakai area Kota Madiun (demo). Lokasi donor otomatis dipakai sebagai origin jika lat/lon surplus tidak diisi.
- Untuk produksi nyata: ganti SQLite -> PostgreSQL+PostGIS, pindah bobot ke config, tambah autentikasi & validasi foto/suhu.
