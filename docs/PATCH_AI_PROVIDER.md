# Patch — Penyedia AI yang bisa diganti (gratis atau berbayar)

Tambahan untuk `docs/SPRINT_KELAS.md` §8. Tujuannya: mode **Cepat** dan mode **Teliti** masing-masing bisa memakai penyedia berbeda, termasuk penyedia gratis yang kompatibel dengan format OpenAI (Groq, Cerebras, OpenRouter, Gemini lewat endpoint kompatibel OpenAI, dan lainnya), tanpa mengubah kode.

## Cara pakai
- Jika KLS-13 **belum** dikerjakan: baca dokumen ini bersama §8 lalu implementasikan langsung di KLS-13/14.
- Jika KLS-13/14 **sudah** selesai: kerjakan sebagai task tambahan **KLS-19** (satu commit).

Prompt:
```
Baca CLAUDE.md, docs/PROGRESS.md, docs/SPRINT_KELAS.md §8, lalu docs/PATCH_AI_PROVIDER.md. Kerjakan patch ini (KLS-19 bila KLS-13/14 sudah selesai, atau gabungkan ke KLS-13/14 bila belum) dengan aturan yang sama seperti sprint: ikuti pola kode yang ada, test dengan mock (tanpa jaringan), satu commit, catat di PROGRESS.md dan DECISIONS.md.
```

## Konfigurasi (env)
Setiap mode punya penyedia sendiri. Nilai bawaan sama seperti sebelumnya (Anthropic), jadi tidak ada yang rusak bagi yang tidak mengubahnya.

| Env | Nilai | Keterangan |
|---|---|---|
| `AI_FAST_PROVIDER` | `anthropic` (default) \| `openai_compat` | |
| `AI_FAST_MODEL` | `claude-haiku-5-5` (default) | nama model di penyedia itu (menggantikan `AI_MODEL_FAST`, nama lama tetap dibaca sebagai alias) |
| `AI_FAST_BASE_URL` | contoh `https://api.groq.com/openai/v1` | hanya `openai_compat`; harus https |
| `AI_FAST_API_KEY` | kunci | hanya `openai_compat`; `anthropic` memakai `ANTHROPIC_API_KEY` |
| `AI_FAST_FREE` | `false` (default) | `true` = biaya dianggap 0 dan batas harian aplikasi (di bawah) berlaku |
| `AI_FAST_APP_DAILY_REQUESTS` | `800` | pagar **seluruh aplikasi** per hari untuk penyedia ini (khusus `FREE=true`), supaya kuota gratis tidak habis oleh satu-dua orang |
| `AI_DEEP_*` | sama seperti di atas | untuk mode Teliti (default `claude-sonnet-5-5`) |
| `AI_FALLBACK_TO_DEEP` | `false` | jika `true` dan penyedia Cepat gagal 429/5xx, ulangi sekali ke penyedia Teliti (hanya bila itu berbayar dan dikonfigurasi); poin yang dipotong tetap poin Cepat |

Fitur AI aktif jika **minimal satu** mode punya penyedia yang terkonfigurasi lengkap. Mode yang tidak terkonfigurasi disembunyikan di UI (mis. hanya ada "Cepat" bila Teliti kosong). `GET /api/meta` melaporkan `{ ai: { fast: bool, deep: bool } }`.

## Implementasi
1. Antarmuka tunggal di `src/modules/ai/providers/`:
   ```ts
   interface ChatProvider {
     stream(req: { system: string; context: string; messages: {role:'user'|'assistant'; content:string}[];
                   maxTokens: number; effort: 'low'|'medium'; signal: AbortSignal },
            onText: (t: string) => void): Promise<{ inputTokens: number; outputTokens: number; stopReason: 'end'|'max_tokens'|'refusal'|'other' }>;
   }
   ```
2. `anthropic.ts` membungkus kode §8.1 yang sudah ada (SDK resmi, `system` dua blok dengan cache pada blok statis).
3. `openai-compat.ts` memakai `fetch` bawaan Node (tanpa dependency baru) ke `${baseUrl}/chat/completions`:
   - body: `{ model, stream: true, stream_options: { include_usage: true }, max_tokens, messages: [{ role: 'system', content: SYSTEM_PROMPT + '\n\n' + context }, ...messages] }`; header `Authorization: Bearer <key>`. Jangan kirim parameter khusus penyedia, `temperature`, atau `reasoning_effort` kecuali dokumen penyedia menyebutnya wajib.
   - parse SSE manual: baca `data: {...}` per baris, kumpulkan `choices[0].delta.content`, berhenti di `data: [DONE]`; ambil `usage` dari chunk terakhir bila ada (jika tidak ada, perkirakan token dari jumlah karakter ÷ 4 dan tandai estimasi).
   - `finish_reason: 'length'` → `max_tokens`; `content_filter` → `refusal`.
   - batalkan lewat `AbortController` saat klien memutus koneksi; timeout 60 detik tanpa chunk.
   - respons HTTP 429/5xx dipetakan ke error yang sama dengan SDK Anthropic (pesan ramah, bisa memicu `AI_FALLBACK_TO_DEEP`).
4. `pricing.ts`: penyedia dengan `FREE=true` mencatat `cost_micro_usd = 0`, tetapi tetap mencatat token dan **menambah penghitung harian aplikasi** (tabel kecil `ai_app_usage(provider_key, day, requests)`); bila melewati `AI_*_APP_DAILY_REQUESTS` → 429 `AI_FREE_QUOTA` "Kuota AI gratis hari ini habis untuk semua pengguna, coba lagi besok" (atau fallback bila aktif).
5. Kuota poin per mahasiswa tetap berlaku untuk semua penyedia.
6. Teks UI jujur: di halaman Asisten tampilkan nama mode saja ("Cepat"/"Teliti"); nama penyedia dan model hanya di halaman `/privasi` (diambil dari konfigurasi) agar pengungkapan data akurat.

## Test (mock `fetch`/SDK, tanpa jaringan)
- stream SSE gaya OpenAI dengan potongan terpisah di tengah baris tetap terparse benar;
- `[DONE]`, `finish_reason: length`, error 429, dan koneksi terputus;
- `FREE=true`: biaya 0, penghitung aplikasi bertambah, melewati batas → 429 `AI_FREE_QUOTA`;
- `AI_FALLBACK_TO_DEEP=true`: gagal Cepat → panggilan kedua ke Teliti, hanya sekali;
- konteks tetap tidak memuat nama/NIM/email di kedua penyedia;
- `scripts/ai-eval.mjs` menerima argumen `--mode fast|deep` dan membaca penyedia dari env yang sama sehingga hasil tiap penyedia bisa dibandingkan.

## Peringatan privasi yang harus tampil di `/privasi`
Sebutkan penyedia yang benar-benar aktif. **Jangan** mengaktifkan tier gratis yang mensyaratkan data dipakai untuk melatih/meningkatkan produk (mis. Google AI Studio tier gratis di luar UE/UK/EEA, Mistral tier Experiment) kecuali pengungkapannya jelas di halaman itu, karena mahasiswa menempelkan isi tugas.
