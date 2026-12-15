# Setup yang kamu kerjakan sendiri (Google, Claude API, Email)

Claude Code mengerjakan semua kodenya, tetapi kunci rahasia hanya bisa kamu buat sendiri. Semua nilai di bawah dimasukkan ke file `.env` di VPS (jangan di-commit). Aplikasi tetap jalan kalau bagian ini belum diisi: tombol Google dan fitur AI otomatis tersembunyi.

Ringkasan yang perlu disiapkan: **domain publik** (sudah ada lewat Cloudflare Tunnel), **halaman Privasi dan Ketentuan** (dibuat otomatis oleh Claude Code di `/privasi` dan `/ketentuan`), **akun Google**, **akun Claude Console + saldo**, dan **SMTP** untuk lupa password.

---

## 1. Login dengan Google

Biaya: gratis.

1. Buka https://console.cloud.google.com lalu buat project baru, misalnya `CampusFlow`.
2. Buka **APIs & Services → OAuth consent screen** (di tampilan baru namanya *Google Auth Platform*). Isi:
   - **App name**: CampusFlow
   - **User support email** dan **Developer contact email**: email kamu
   - **Logo**: kosongkan dulu. Logo baru ditampilkan setelah aplikasi lolos verifikasi Google
   - **App home page**: `https://campusflow.reezakim.my.id`
   - **Privacy policy**: `https://campusflow.reezakim.my.id/privasi`
   - **Terms of service**: `https://campusflow.reezakim.my.id/ketentuan`
   - **Authorized domains**: `reezakim.my.id` (domain utama, bukan subdomain)
   - **Audience / User type**: **External**
3. **Scopes**: hanya `openid`, `email`, `profile`. Jangan tambah scope lain. Dengan scope dasar ini biasanya tidak perlu proses verifikasi aplikasi yang panjang, tetapi cek notifikasi di console kalau ada permintaan tambahan.
4. **Publishing status**: ubah dari *Testing* menjadi **In production**. Jika dibiarkan *Testing*, hanya maksimal 100 test user yang bisa masuk dan loginnya kedaluwarsa tiap 7 hari. Ini jebakan paling umum.
5. **Clients → Create client → Web application**. Isi:
   - **Authorized redirect URIs** (harus persis sama, termasuk `https` dan tanpa garis miring di akhir):
     - `https://campusflow.reezakim.my.id/api/auth/google/callback`
     - `http://localhost:3000/api/auth/google/callback` (untuk uji lokal)
   - **Authorized JavaScript origins** boleh dikosongkan karena aplikasi memakai alur redirect, bukan skrip Google.
6. Salin **Client ID** dan **Client secret** ke `.env`:
   ```
   GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=xxxx
   ```
7. Restart: `docker compose up -d`. Tombol "Masuk dengan Google" muncul otomatis.

Catatan: redirect URI hanya boleh memakai domain asli (atau `localhost`); alamat IP dan domain tanpa TLD publik ditolak Google.

---

## 2. Asisten AI (Claude API)

Biaya: bayar per pemakaian (prabayar). Ini yang paling perlu dikontrol.

1. Daftar di **Claude Console** (platform.claude.com). Akun ini terpisah dari langganan claude.ai.
2. **Billing**: beli kredit prabayar (mulai kecil, misalnya US$10) dan **matikan auto-reload**. Saldo habis berarti AI berhenti sendiri, jadi ini pagar biaya terkuat.
3. **API Keys → Create key** (sebaiknya dalam workspace khusus `campusflow`). Kunci hanya tampil sekali. Isi `.env`:
   ```
   ANTHROPIC_API_KEY=sk-ant-...
   AI_FAST_MODEL=claude-haiku-5-5
   AI_DEEP_MODEL=claude-sonnet-5-5
   AI_DAILY_POINTS=30
   AI_MONTHLY_BUDGET_USD=20
   ```
4. Jangan pernah menaruh kunci di frontend atau repo. Hanya server yang memakainya.

### Memilih model dan perkiraan biaya
Harga per juta token (input / output), dari daftar harga Anthropic saat dokumen ini dibuat. Cek ulang di halaman harga resmi sebelum memutuskan.

| Model | Harga | Perkiraan per pesan* | Cocok untuk |
|---|---|---|---|
| `claude-haiku-5-5` | $0,10 / $0,50 | ± US$0,0007 (≈ Rp12) | Mode **Cepat**: tanya konsep, ringkas, jelaskan instruksi tugas |
| `claude-sonnet-5-5` | $2 / $10 | ± US$0,013 (≈ Rp210) | Mode **Teliti**: hitungan, debugging, analisis yang butuh ketelitian |
| `claude-opus-5-5` | $4 / $20 | ± US$0,025 (≈ Rp410) | Tidak dipakai default; terlalu mahal untuk chat harian |

\*Asumsi kasar: 3.000 token masuk (konteks + riwayat) dan 700 token keluar, kurs ± Rp16.500. Token "berpikir" bisa menambah sekitar 1,5–2 kali di sisi output. Angka ini perkiraan, bukan janji.

Contoh skenario: 500 mahasiswa aktif × 5 pesan per minggu ≈ 10.800 pesan/bulan. Jika 80% mode Cepat dan 20% mode Teliti, kira-kira **US$30–40 per bulan** (± Rp0,5–0,7 juta). Kalau semuanya mode Teliti bisa lebih dari US$140. Karena itu aplikasi punya kuota poin harian per mahasiswa (Cepat 1 poin, Teliti 3 poin) dan pagar anggaran bulanan. Mulai dari `AI_DAILY_POINTS=30` dan turunkan kalau biaya terasa berat.

### Pilihan lain: penyedia gratis (format OpenAI)
Tiap mode bisa memakai penyedia sendiri. Contoh Groq untuk mode Cepat:
```
AI_FAST_PROVIDER=openai_compat
AI_FAST_MODEL=openai/gpt-oss-120b
AI_FAST_BASE_URL=https://api.groq.com/openai/v1
AI_FAST_API_KEY=gsk_...
AI_FAST_FREE=true
AI_FAST_APP_DAILY_REQUESTS=80
```
Kuncinya dibuat di console.groq.com → API Keys. Tanpa `ANTHROPIC_API_KEY`, hanya mode Cepat yang tampil.

Pertimbangkan sebelum memilih gratis:
- **Kuotanya kecil dan dipakai bersama.** Halaman batas Groq (dibaca 13 Desember 2026) mencantumkan 8.000 token per menit dan 200.000 token per hari untuk model itu, per organisasi. Dengan 2.000 sampai 3.000 token per pesan, itu sekitar 3 pesan per menit dan 70 sampai 100 pesan per hari untuk **seluruh** pengguna. Beberapa blog menyebut batas gratis akan diturunkan lagi; cek halaman batas di akunmu.
- **Privasi.** Groq menyatakan tidak menyimpan isi permintaan secara bawaan, kecuali untuk memeriksa gangguan atau penyalahgunaan (paling lama 30 hari). Halaman itu tidak menyebut soal pelatihan model. Aktifkan *Zero Data Retention* di Data Controls. Jangan memakai paket gratis yang memakai data untuk pelatihan, karena mahasiswa menempelkan isi tugas.
- **Biaya yang dihemat kecil.** Haiku 5.5 sekitar Rp12 per pesan; kredit US$5 cukup untuk ribuan pesan mode Cepat.
- `/privasi` otomatis menyebut penyedia dan model yang aktif.

Uji penyedia dengan `npm run ai:eval -- --mode fast` (atau `deep`), lalu baca `docs/ai-eval-last.md`.

### Soal "akurat 100%"
Tidak ada AI yang bisa dijamin akurat 100%, dan kamu sebaiknya tidak menjanjikannya ke teman-temanmu. Yang dikerjakan di aplikasi untuk menekan salah:
- Lingkup dikunci ke akademik lewat system prompt; permintaan di luar itu ditolak sopan.
- Aturan "jangan mengarang": kalau tidak yakin AI harus mengaku, tidak membuat DOI/jurnal/URL palsu.
- Konteks asli mahasiswa (tugas, jadwal, info PJ) dikirim supaya jawabannya relevan, bukan tebakan.
- Mode **Teliti** memakai model lebih kuat untuk hitungan dan kode.
- Peran tutor: membimbing, tidak menulis tugas untuk dikumpulkan (menjaga integritas akademik).
- Tombol 👍/👎 dan catatan "bisa keliru, cek ulang" di setiap jawaban.
- Skrip `scripts/ai-eval.mjs` untuk menguji 20 pertanyaan emas setiap kali prompt atau model diganti.

Peningkatan akurasi terbesar berikutnya (ada di backlog): PJ mengunggah **bahan kuliah** per mata kuliah dan AI menjawab dengan kutipan dari bahan itu, sehingga jawabannya mengikuti materi dosen, bukan sekadar pengetahuan umum.

### Privasi
Server hanya mengirim isi pertanyaan dan konteks tugas ke penyedia AI yang dikonfigurasi, **tanpa nama, NIM, atau email**. Cek kebijakan privasi/retensi data penyedia itu yang terbaru sebelum peluncuran, lalu pastikan halaman `/privasi` mencerminkannya.

---

## 3. Email untuk "Lupa password"

Karena tidak ada admin yang bisa mereset password, reset **hanya lewat email** (atau pakai login Google, yang tidak butuh password). Jadi SMTP sebaiknya diaktifkan sebelum dibuka ke banyak orang.

Pilihan paling gampang:
- **Gmail** (cepat untuk mulai): aktifkan verifikasi 2 langkah, buat **App Password**, lalu `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_USER=emailmu@gmail.com`, `SMTP_PASS=<app password>`. Batas kirim harian terbatas (sekitar 500 email) dan pengirimnya terlihat sebagai Gmail pribadi.
- **Layanan email transaksional** (Brevo, Resend, dan sejenisnya): umumnya punya paket gratis dengan kuota harian atau bulanan (cek batas terbaru), pengirim memakai domainmu. Lebih rapi untuk jangka panjang; tambahkan record SPF/DKIM dari penyedia di DNS Cloudflare supaya email tidak masuk spam.

Isi `.env`:
```
EMAIL_ENABLED=true
SMTP_HOST=...
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM="CampusFlow <noreply@domainmu>"
SUPPORT_EMAIL=emailmu@domainmu
```

### Variabel `.env` untuk email

Email dipakai **hanya untuk "Lupa password"** (`src/modules/auth/reset.ts`). Pengingat deadline dan notifikasi lain memakai Web Push dan notifikasi dalam aplikasi, bukan email.

| Variabel | Wajib | Keterangan |
|---|---|---|
| `EMAIL_ENABLED` | ya | `true` untuk mengaktifkan. Bila `true`, `SMTP_HOST` dan `MAIL_FROM` wajib atau app menolak start |
| `SMTP_HOST` | ya | Mis. `smtp.gmail.com`, `smtp-relay.brevo.com`, `smtp.resend.com` |
| `SMTP_PORT` | tidak | Default `587` (STARTTLS). `465` = TLS langsung. Tidak ada variabel `SMTP_SECURE`: mode ditentukan dari port |
| `SMTP_USER` | tidak | Kosong = tanpa login. Bila diisi, TLS diwajibkan (`requireTLS`) |
| `SMTP_PASS` | bila `SMTP_USER` ada | Password SMTP / App Password / API key |
| `MAIL_FROM` | ya | Mis. `"CampusFlow <noreply@reezakim.my.id>"`. Domainnya harus domain yang diizinkan penyedia |
| `SUPPORT_EMAIL` | tidak | Kontak di halaman privasi, terpisah dari SMTP |

Uji tanpa menyentuh database: `node scripts/test-email.mjs --verify` (cek login saja) lalu `node scripts/test-email.mjs alamatmu@gmail.com` (kirim email uji). Skrip membaca `.env` dan tidak mencetak password. Setelah lulus: `docker compose up -d app`, lalu coba "Lupa password" dengan akun sungguhan.

### Record DNS untuk relay eksternal (domain `reezakim.my.id`)

Nilai pastinya diberikan dashboard penyedia; yang di bawah polanya. Di Cloudflare, set semua record email ke **DNS only** (awan abu-abu), bukan Proxied.

| Tipe | Nama | Isi | Keterangan |
|---|---|---|---|
| TXT | `@` | `v=spf1 include:<spf-penyedia> ~all` | Satu record SPF per domain; bila sudah ada, gabungkan `include:`-nya. Contoh `<spf-penyedia>`: `spf.brevo.com`, `amazonses.com`, `_spf.resend.com` |
| CNAME / TXT | `<selector>._domainkey` | dari penyedia | DKIM. Penyedia memberi 1–3 record; salin persis |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:emailmu@reezakim.my.id; adkim=r; aspf=r` | Mulai `p=none` (hanya memantau). Setelah 2–4 minggu bersih, naikkan ke `p=quarantine` |
| MX | `@` | (jangan diubah) | Hanya perlu bila ingin menerima email di domain itu; mengirim tidak butuh MX baru |

Beberapa penyedia juga meminta record `return-path`/bounce (CNAME, mis. `bounce` atau `send`) dan TXT verifikasi domain. Pasang juga. Verifikasi dengan tombol "Verify" di dashboard penyedia, lalu kirim email uji ke Gmail dan cek "Show original": SPF, DKIM, DMARC harus `PASS`.

Catatan: `MAIL_FROM` memakai domain yang sama dengan record di atas agar DMARC selaras. Bila memakai Gmail pribadi, tidak ada record DNS yang perlu dipasang, tetapi pengirimnya akan terlihat sebagai alamat Gmail itu.

---

## 4. Daftar `.env` baru (ringkas)
```
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
ANTHROPIC_API_KEY=
AI_FAST_MODEL=claude-haiku-5-5
AI_DEEP_MODEL=claude-sonnet-5-5
AI_DAILY_POINTS=30
AI_MONTHLY_BUDGET_USD=20
CLASS_MAX_MEMBERS=200
CLASS_MAX_PER_USER=5
CLASS_MAX_OWNED=3
SUPPORT_EMAIL=
```
Peneliti (akses hasil formulir) tetap ditentukan lewat `ADMIN_EMAILS` di `.env`.

## 5. Uji manual setelah semuanya diisi
1. Masuk dengan Google memakai akun baru → onboarding muncul.
2. Masuk dengan Google memakai email yang sebelumnya daftar lewat password → akun tergabung.
3. Buat kelas, buka tautan `/j/KODE` di HP lain (atau jendela penyamaran), bergabung.
4. Kirim tautan ke WhatsApp dan lihat pratinjaunya.
5. Chat AI mode Cepat dan Teliti; cek saldo di Claude Console berkurang wajar.
6. Lupa password → email masuk (cek folder spam).
7. Jalankan `npm run ai:eval -- --mode fast` (lalu `--mode deep`) dan baca `docs/ai-eval-last.md`.
