/**
 * Pembuatan draf panduan pengerjaan oleh AI. Hasilnya TIDAK disimpan di sini: dikembalikan ke klien untuk
 * ditinjau dan diubah, lalu disimpan lewat `saveGuide` (PJ meninjau sebelum anggota melihatnya).
 */
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import type { Task, User } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { clip } from '../../lib/text.js';
import { formatDateShort, formatDueShort, localDateString } from '../../lib/time.js';
import { aiConfig, type AiMode, type ModeConfig } from '../ai/config.js';
import { cleanContext, documentBlock, redactIdentity } from '../ai/context.js';
import type { TokenUsage } from '../ai/pricing.js';
import { SYSTEM_PROMPT } from '../ai/prompt.js';
import { ProviderError, type ChatProvider } from '../ai/providers/types.js';
import { assertBudget, recordUsage, refundPoints, reserveAppRequest, spendPoints } from '../ai/usage.js';
import { GUIDE_MAX_CHARS } from './guide.js';
import type { DocumentText } from './service.js';

/** Panduan lebih berat dari satu pesan chat. */
export const GUIDE_POINTS = 2;
const GUIDE_MAX_TOKENS = 2500;
const GUIDE_DOC_CHARS = 10_000;
const GUIDE_TIMEOUT_MS = 90_000;
const MIN_SOURCE_CHARS = 30;

export const GUIDE_INSTRUCTIONS = `TUGAS KHUSUS: PANDUAN PENGERJAAN
Susun panduan pengerjaan untuk tugas di blok <konteks_mahasiswa>. Tulis tepat tujuh bagian ini, berurutan, masing-masing diawali judul "## ":

## Yang diminta
Apa yang harus dikumpulkan, bentuk atau format berkasnya, dan batas panjang, bobot, atau ketentuan lain yang tertulis.

## Template
Kerangka isi: daftar bagian beserta satu kalimat petunjuk isi tiap bagian. Jangan menulis isi jadi; ini kerangka untuk diisi mahasiswa sendiri.

## Sumber yang perlu dicari
Jenis sumber dan kata kunci pencarian. Jangan menulis judul, penulis, tahun, DOI, atau alamat web yang tidak ada di dokumen.

## Yang perlu disiapkan
Alat, data, akun, atau berkas yang dibutuhkan sebelum mulai.

## Langkah pengerjaan
Daftar bernomor, berurutan, dengan perkiraan waktu dalam hari sebelum deadline.

## Periksa sebelum mengumpulkan
Daftar periksa singkat.

## Belum disebut di dokumen
Hal yang penting tetapi tidak tertulis di dokumen, dan sebaiknya ditanyakan ke PJ atau dosen. Tulis "Tidak ada" bila semuanya sudah jelas.

Aturan: ketentuan (format, bobot, aturan, deadline) hanya boleh diambil dari dokumen dan konteks, jangan ditebak. Kamu tutor, bukan joki: panduan ini tidak boleh berisi jawaban atau isi laporan yang siap dikumpulkan. Jangan memakai LaTeX. Maksimal sekitar 700 kata.`;

export interface GuideSource {
  title: string;
  course: string;
  description: string | null;
  dueAt: Date;
  texts: DocumentText[];
}

export const sourceOf = (
  task: Pick<Task, 'title' | 'course' | 'description' | 'dueAt'>,
  texts: DocumentText[],
): GuideSource => ({
  title: task.title,
  course: task.course,
  description: task.description,
  dueAt: task.dueAt,
  texts,
});

/** Konteks yang dikirim ke penyedia AI: tanpa nama, NIM, dan email pembuatnya. */
export function guideContext(
  user: Pick<User, 'name' | 'nim' | 'email' | 'timezone'>,
  src: GuideSource,
  now: Date,
) {
  const tz = user.timezone;
  const line = (s: string) => cleanContext(s).replace(/\s+/g, ' ').trim();
  const lines = [
    `Hari ini: ${formatDateShort(now, tz)}`,
    '',
    'Tugas yang dibuatkan panduan:',
    `Judul: ${line(src.title)}`,
    `Mata kuliah: ${line(src.course)}`,
    `Deadline: ${formatDueShort(src.dueAt, tz)}`,
    `Instruksi: ${clip(cleanContext(src.description ?? '(tidak ada)'), 1000)}`,
    ...documentBlock(src.texts, GUIDE_DOC_CHARS),
  ];
  return `<konteks_mahasiswa>\n${redactIdentity(user, lines.join('\n'))}\n</konteks_mahasiswa>`;
}

/** Cukup bahan untuk dibuatkan panduan: ada dokumen terbaca, atau instruksi yang bermakna. */
export function hasEnoughSource(src: GuideSource): boolean {
  return src.texts.length > 0 || (src.description ?? '').trim().length >= MIN_SOURCE_CHARS;
}

function friendly(err: unknown, logger: Logger): AppError {
  const known = err instanceof ProviderError ? err : null;
  logger.error(
    { reason: known?.message ?? (err instanceof Error ? err.name : 'unknown'), status: known?.meta.status },
    'pembuatan panduan AI gagal',
  );
  if (known?.kind === 'busy')
    return new AppError(503, 'AI_BUSY', 'Asisten sedang ramai, coba lagi sebentar.');
  if (known?.kind === 'network')
    return new AppError(503, 'AI_UNREACHABLE', 'Asisten tidak bisa dihubungi. Coba lagi sebentar lagi.');
  return new AppError(502, 'AI_ERROR', 'Asisten sedang bermasalah. Coba lagi nanti.');
}

export function createGuideGenerator(
  env: Env,
  providers: Record<AiMode, ChatProvider | null>,
  defaultLogger: Logger,
) {
  const config = aiConfig(env);
  /** Mode Cepat dulu; Teliti hanya bila Cepat tidak ada. */
  const pick = (): { config: ModeConfig; provider: ChatProvider } | null => {
    for (const mode of ['fast', 'deep'] as const) {
      const c = config[mode];
      const provider = providers[mode];
      if (c && provider) return { config: c, provider };
    }
    return null;
  };
  const available = () => pick() !== null;

  async function generate(user: User, src: GuideSource, logger: Logger = defaultLogger): Promise<string> {
    const target = pick();
    if (!target) throw new AppError(503, 'AI_DISABLED', 'Asisten AI belum aktif di server ini.');
    if (!hasEnoughSource(src))
      throw new AppError(
        400,
        'GUIDE_NO_SOURCE',
        'Lampirkan dokumen tugas atau tulis instruksinya dulu, supaya panduan tidak mengarang.',
      );
    const now = new Date();
    const day = localDateString(now);
    if (!target.config.free) await assertBudget(env, day, logger);
    await spendPoints(user.id, day, GUIDE_POINTS, env.AI_DAILY_POINTS);
    try {
      if (!(await reserveAppRequest(target.config, day)))
        throw new AppError(
          429,
          'AI_FREE_QUOTA',
          'Kuota AI gratis hari ini habis untuk semua pengguna, coba lagi besok.',
        );
    } catch (err) {
      await refundPoints(user.id, day, GUIDE_POINTS);
      throw err;
    }
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), GUIDE_TIMEOUT_MS);
    let text = '';
    try {
      const result = await target.provider.stream(
        {
          system: `${SYSTEM_PROMPT}\n\n${GUIDE_INSTRUCTIONS}`,
          context: guideContext(user, src, now),
          messages: [{ role: 'user', content: 'Buatkan panduan pengerjaan untuk tugas ini.' }],
          maxTokens: GUIDE_MAX_TOKENS,
          effort: 'low',
          signal: control.signal,
        },
        (delta) => {
          text += delta;
        },
      );
      const usage: TokenUsage = { input: result.inputTokens, output: result.outputTokens };
      await recordUsage(user.id, day, target.config, usage);
      if (!text.trim()) throw new ProviderError('other', 'jawaban kosong');
      if (result.stopReason === 'refusal') throw new ProviderError('other', 'ditolak penyedia');
      return clip(text.trim(), GUIDE_MAX_CHARS);
    } catch (err) {
      await refundPoints(user.id, day, GUIDE_POINTS);
      throw err instanceof AppError ? err : friendly(err, logger);
    } finally {
      clearTimeout(timer);
    }
  }

  return { generate, available };
}

export type GuideGenerator = ReturnType<typeof createGuideGenerator>;
