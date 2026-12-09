# Cara memulai dengan Claude Code

1. Ekstrak paket ini ke folder kosong, misalnya `campusflow/`.
2. Pastikan di laptop sudah ada: Node.js 24, Docker Desktop (atau Docker Engine + Compose), Git.
3. Buka terminal di folder itu, jalankan `claude`.
4. Tempel prompt di bawah ini sebagai pesan pertama.
5. Agar bisa jalan tanpa banyak konfirmasi, pakai mode auto-accept (Shift+Tab) atau izinkan perintah `npm`, `npx`, `docker compose`, `git` saat diminta.
6. Kalau sesi terputus atau konteks penuh, buka sesi baru dan tempel prompt "Lanjutkan" di bawah.

## Prompt pertama

```
Baca CLAUDE.md lalu semua file di docs/. Kerjakan docs/SPRINT_PLAN.md dari Sprint 0 sampai Sprint 5 secara berurutan dan otonom, sesuai aturan di CLAUDE.md: satu task satu commit, verifikasi acceptance criteria sebelum mencentang, update docs/PROGRESS.md setiap task, dan jalankan test + smoke di akhir setiap sprint. Jangan berhenti minta konfirmasi di antara task atau sprint. Untuk keperluan dev lokal, buat file .env dari .env.example dengan nilai dev (password acak, VAPID baru via npm run vapid, APP_ORIGIN http://localhost:3000, COOKIE_SECURE=false, DEV_ENDPOINTS=true). Mulai sekarang dari Sprint 0.
```

## Prompt "Lanjutkan" (sesi baru)

```
Baca CLAUDE.md dan docs/PROGRESS.md. Lanjutkan dari task pertama yang belum dicentang di docs/SPRINT_PLAN.md, dengan aturan yang sama, sampai semua sprint selesai.
```

## Setelah selesai
- Coba lokal: `docker compose -f compose.yaml -f compose.dev.yaml up -d --build` → http://localhost:3000
- Deploy ke VPS: ikuti `docs/DEPLOYMENT.md`.
- File ini boleh dihapus setelah proyek jalan.
