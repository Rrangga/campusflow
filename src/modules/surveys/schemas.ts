import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SurveyQuestion } from '../../db/schema.js';

/** Teks persetujuan default (SPRINT_ADMIN §6). */
export const DEFAULT_CONSENT_TEXT =
  'Data yang kamu isi digunakan untuk penelitian proyek Computational Thinking tentang pengelolaan waktu belajar mahasiswa. Data dikumpulkan seminimal mungkin, hanya diakses oleh tim proyek, tidak dipublikasikan dengan identitas pribadi, dan akan dihapus ketika tidak lagi diperlukan. Mengisi formulir ini bersifat sukarela.';
export const CONSENT_CHECKBOX_LABEL = 'Saya memahami dan setuju untuk berpartisipasi.';

export const MAX_QUESTIONS = 40;
export const SCALE_MIN = 1;
export const SCALE_MAX = 5;
export const SHORT_TEXT_MAX = 300;
export const LONG_TEXT_MAX = 3000;

export const QUESTION_TYPES = ['single', 'multiple', 'scale', 'short_text', 'long_text'] as const;
const CHOICE_TYPES = new Set(['single', 'multiple']);

const optionalLabel = (max: number, name: string) =>
  z
    .string({ error: `${name} harus berupa teks` })
    .trim()
    .max(max, `${name} maksimal ${max} karakter`)
    .optional()
    .transform((v) => (v ? v : undefined));

const questionSchema = z
  .object({
    id: z
      .string({ error: 'ID pertanyaan harus berupa teks' })
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,40}$/, 'ID pertanyaan hanya huruf, angka, _ atau - (maks 40)')
      .optional(),
    type: z.enum(QUESTION_TYPES, { error: 'Tipe pertanyaan tidak dikenal' }),
    label: z
      .string({ error: 'Pertanyaan wajib diisi' })
      .trim()
      .min(1, 'Pertanyaan wajib diisi')
      .max(300, 'Pertanyaan maksimal 300 karakter'),
    required: z.boolean({ error: 'Wajib harus true/false' }).default(false),
    options: z
      .array(
        z
          .string({ error: 'Opsi harus berupa teks' })
          .trim()
          .min(1, 'Opsi tidak boleh kosong')
          .max(200, 'Opsi maksimal 200 karakter'),
        { error: 'Opsi harus berupa daftar' },
      )
      .optional(),
    scaleMin: z.literal(SCALE_MIN, { error: `Skala dimulai dari ${SCALE_MIN}` }).optional(),
    scaleMax: z.literal(SCALE_MAX, { error: `Skala berakhir di ${SCALE_MAX}` }).optional(),
    minLabel: optionalLabel(50, 'Label skala'),
    maxLabel: optionalLabel(50, 'Label skala'),
  })
  .superRefine((q, ctx) => {
    if (!CHOICE_TYPES.has(q.type)) return;
    const opts = q.options ?? [];
    if (opts.length < 2 || opts.length > 10)
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Pilihan harus 2–10 opsi' });
    const seen = new Set<string>();
    opts.forEach((o, i) => {
      const k = o.toLowerCase();
      if (seen.has(k))
        ctx.addIssue({ code: 'custom', path: ['options', i], message: 'Opsi tidak boleh kembar' });
      seen.add(k);
    });
  })
  .transform((q): SurveyQuestion => {
    const base = { id: q.id ?? '', type: q.type, label: q.label, required: q.required };
    if (CHOICE_TYPES.has(q.type)) return { ...base, options: q.options ?? [] };
    if (q.type === 'scale')
      return {
        ...base,
        scaleMin: SCALE_MIN,
        scaleMax: SCALE_MAX,
        ...(q.minLabel ? { minLabel: q.minLabel } : {}),
        ...(q.maxLabel ? { maxLabel: q.maxLabel } : {}),
      };
    return base;
  });

/** Daftar pertanyaan: maks 40, ID unik (dibuat otomatis bila kosong). */
export const questionsSchema = z
  .array(questionSchema, { error: 'Pertanyaan harus berupa daftar' })
  .max(MAX_QUESTIONS, `Maksimal ${MAX_QUESTIONS} pertanyaan`)
  .superRefine((qs, ctx) => {
    const seen = new Set<string>();
    qs.forEach((q, i) => {
      if (!q.id) return;
      if (seen.has(q.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: 'ID pertanyaan kembar' });
      seen.add(q.id);
    });
  })
  .transform((qs) => qs.map((q) => (q.id ? q : { ...q, id: `q_${randomUUID().slice(0, 8)}` })));

const title = z
  .string({ error: 'Judul wajib diisi' })
  .trim()
  .min(1, 'Judul wajib diisi')
  .max(150, 'Judul maksimal 150 karakter');
const description = z
  .string({ error: 'Deskripsi harus berupa teks' })
  .trim()
  .max(1000, 'Deskripsi maksimal 1000 karakter')
  .nullable()
  .transform((v) => (v ? v : null));
const consentText = z
  .string({ error: 'Teks persetujuan wajib diisi' })
  .trim()
  .min(1, 'Teks persetujuan wajib diisi')
  .max(2000, 'Teks persetujuan maksimal 2000 karakter');
const delaySeconds = z
  .number({ error: 'Jeda harus angka (detik)' })
  .int('Jeda harus bilangan bulat')
  .min(10, 'Jeda minimal 10 detik')
  .max(3600, 'Jeda maksimal 3600 detik');

export const createSurveySchema = z
  .object({
    title,
    description: description.optional().transform((v) => v ?? null),
    consentText: consentText.default(DEFAULT_CONSENT_TEXT),
    delaySeconds: delaySeconds.default(60),
    questions: questionsSchema.default([]),
  })
  .strict();
export type CreateSurveyInput = z.output<typeof createSurveySchema>;

export const updateSurveySchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    consentText: consentText.optional(),
    delaySeconds: delaySeconds.optional(),
    questions: questionsSchema.optional(),
  })
  .strict();
export type UpdateSurveyInput = z.output<typeof updateSurveySchema>;

export const promptActionSchema = z.object({
  action: z.enum(['shown', 'snooze', 'dismiss'], { error: 'Aksi harus shown, snooze, atau dismiss' }),
});
export type PromptAction = z.output<typeof promptActionSchema>['action'];

export const submitResponseSchema = z.object({
  consent: z.literal(true, { error: 'Centang persetujuan terlebih dahulu' }),
  answers: z.record(z.string(), z.unknown(), { error: 'Jawaban harus berupa objek' }),
  durationSeconds: z
    .number({ error: 'Durasi harus angka' })
    .int('Durasi harus bilangan bulat')
    .min(0, 'Durasi tidak valid')
    .max(86_400, 'Durasi tidak valid')
    .optional(),
});
export type SubmitResponseInput = z.output<typeof submitResponseSchema>;

export const listResponsesQuery = z.object({
  q: z.string().trim().max(100, 'Kata kunci terlalu panjang').optional(),
  page: z.coerce.number({ error: 'Halaman harus angka' }).int().min(1).max(10_000).default(1),
});

export const exportQuery = z.object({
  anonymous: z
    .enum(['true', 'false', '1', '0'], { error: 'anonymous harus true atau false' })
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});
