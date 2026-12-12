import { and, asc, count, desc, eq, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import {
  surveyPrompts,
  surveyResponses,
  surveys,
  users,
  type Survey,
  type SurveyAnswers,
  type SurveyAnswerValue,
  type SurveyPrompt,
  type SurveyQuestion,
  type User,
} from '../../db/schema.js';
import { formatLocalDateTime, type CsvCell } from '../../lib/csv.js';
import { AppError, notFound, validationError, type FieldErrors } from '../../lib/errors.js';
import { escapeLike } from '../../lib/sql.js';
import { percent, surveyCounts, type SurveyCounts } from '../admin/service.js';
import {
  LONG_TEXT_MAX,
  SHORT_TEXT_MAX,
  type CreateSurveyInput,
  type PromptAction,
  type SubmitResponseInput,
  type UpdateSurveyInput,
} from './schemas.js';

export const SURVEY_NOT_FOUND = 'Formulir tidak ditemukan.';
export const RESPONSE_NOT_FOUND = 'Jawaban tidak ditemukan.';
const SNOOZE_MS = 24 * 60 * 60 * 1000;
const RESPONSES_PAGE_SIZE = 20;

// ---------------------------------------------------------------- DTO

export interface SurveyDto {
  id: string;
  title: string;
  description: string | null;
  consentText: string;
  delaySeconds: number;
  questions: SurveyQuestion[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const toDto = (s: Survey): SurveyDto => ({
  id: s.id,
  title: s.title,
  description: s.description,
  consentText: s.consentText,
  delaySeconds: s.delaySeconds,
  questions: s.questions,
  isActive: s.isActive,
  createdAt: s.createdAt.toISOString(),
  updatedAt: s.updatedAt.toISOString(),
});

export type AdminSurveyDto = SurveyDto & {
  counts: SurveyCounts;
  locked: boolean;
  createdByName: string | null;
};

async function toAdminDto(s: Survey, createdByName: string | null): Promise<AdminSurveyDto> {
  const counts = await surveyCounts(s.id);
  return { ...toDto(s), counts, locked: counts.completed > 0, createdByName };
}

/** Bentuk publik untuk mahasiswa (tanpa metadata admin). */
const toPublicSurvey = (s: Survey) => ({
  id: s.id,
  title: s.title,
  description: s.description,
  consentText: s.consentText,
  questions: s.questions,
});

// ---------------------------------------------------------------- Mahasiswa

async function activeSurvey(): Promise<Survey | null> {
  const [s] = await getDb().select().from(surveys).where(eq(surveys.isActive, true)).limit(1);
  return s ?? null;
}

async function getPrompt(surveyId: string, userId: string): Promise<SurveyPrompt | null> {
  const [p] = await getDb()
    .select()
    .from(surveyPrompts)
    .where(and(eq(surveyPrompts.surveyId, surveyId), eq(surveyPrompts.userId, userId)))
    .limit(1);
  return p ?? null;
}

async function hasResponded(surveyId: string, userId: string): Promise<boolean> {
  const [r] = await getDb()
    .select({ id: surveyResponses.id })
    .from(surveyResponses)
    .where(and(eq(surveyResponses.surveyId, surveyId), eq(surveyResponses.userId, userId)))
    .limit(1);
  return Boolean(r);
}

export type PromptStatus = SurveyPrompt['status'] | null;
export interface PromptState {
  eligible: boolean;
  /** Boleh mengisi (mis. dari Profil) walau popup tidak eligible: mahasiswa yang belum mengisi. */
  canRespond: boolean;
  delaySeconds: number;
  status: PromptStatus;
  snoozeUntil: string | null;
}

function promptState(
  s: Survey,
  user: User,
  p: SurveyPrompt | null,
  responded: boolean,
  now: Date,
): PromptState {
  const isStudent = user.role === 'student';
  const status: PromptStatus = responded ? 'completed' : (p?.status ?? null);
  const snoozed = p?.snoozeUntil ? p.snoozeUntil.getTime() > now.getTime() : false;
  const canRespond = isStudent && !responded;
  return {
    eligible: canRespond && status !== 'dismissed' && status !== 'completed' && !snoozed,
    canRespond,
    delaySeconds: s.delaySeconds,
    status,
    snoozeUntil: p?.snoozeUntil && snoozed ? p.snoozeUntil.toISOString() : null,
  };
}

/** GET /survey/active — formulir aktif + status popup user. */
export async function getActiveForUser(user: User, now = new Date()) {
  const s = await activeSurvey();
  if (!s) return { survey: null, prompt: null };
  const [p, responded] = await Promise.all([getPrompt(s.id, user.id), hasResponded(s.id, user.id)]);
  return { survey: toPublicSurvey(s), prompt: promptState(s, user, p, responded, now) };
}

async function requireActiveSurvey(id: string): Promise<Survey> {
  const [s] = await getDb()
    .select()
    .from(surveys)
    .where(and(eq(surveys.id, id), eq(surveys.isActive, true)))
    .limit(1);
  if (!s) throw notFound('Formulir tidak ditemukan atau sudah ditutup.');
  return s;
}

const adminCannotRespond = () =>
  new AppError(403, 'FORBIDDEN', 'Akun admin tidak ikut mengisi formulir responden.');

/** POST /survey/:id/prompt — catat popup tampil / nanti saja / jangan tampilkan lagi. */
export async function recordPrompt(user: User, surveyId: string, action: PromptAction, now = new Date()) {
  const s = await requireActiveSurvey(surveyId);
  if (user.role !== 'student') throw adminCannotRespond();
  const responded = await hasResponded(s.id, user.id);
  const existing = await getPrompt(s.id, user.id);
  if (!responded) {
    const status = action === 'shown' ? 'shown' : action === 'snooze' ? 'snoozed' : 'dismissed';
    const snoozeUntil = action === 'snooze' ? new Date(now.getTime() + SNOOZE_MS) : null;
    // "shown" tidak mengubah keputusan "jangan tampilkan lagi" (mis. dibuka ulang dari Profil).
    const keepDismissed = action === 'shown' && existing?.status === 'dismissed';
    const nextStatus = keepDismissed ? 'dismissed' : status;
    const shownInc = action === 'shown' ? 1 : 0;
    await getDb()
      .insert(surveyPrompts)
      .values({
        surveyId: s.id,
        userId: user.id,
        status: nextStatus,
        shownCount: Math.max(shownInc, 1),
        snoozeUntil,
      })
      .onConflictDoUpdate({
        target: [surveyPrompts.surveyId, surveyPrompts.userId],
        set: {
          status: nextStatus,
          shownCount: sql`greatest(${surveyPrompts.shownCount} + ${shownInc}, 1)`,
          snoozeUntil: keepDismissed ? sql`${surveyPrompts.snoozeUntil}` : snoozeUntil,
          updatedAt: now,
        },
      });
  }
  const p = await getPrompt(s.id, user.id);
  return promptState(s, user, p, responded, now);
}

const isEmptyAnswer = (v: unknown) =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0);

/** Validasi jawaban terhadap pertanyaan formulir. Kunci tak dikenal diabaikan. */
export function validateAnswers(questions: SurveyQuestion[], raw: Record<string, unknown>): SurveyAnswers {
  const fields: FieldErrors = {};
  const clean: SurveyAnswers = {};
  for (const q of questions) {
    const key = `answers.${q.id}`;
    const v = raw[q.id];
    if (isEmptyAnswer(v)) {
      if (q.required) fields[key] = 'Wajib diisi';
      continue;
    }
    switch (q.type) {
      case 'single':
        if (typeof v !== 'string' || !(q.options ?? []).includes(v))
          fields[key] = 'Pilih salah satu opsi yang tersedia';
        else clean[q.id] = v;
        break;
      case 'multiple': {
        const arr = Array.isArray(v) ? v : [v];
        if (!arr.every((x) => typeof x === 'string' && (q.options ?? []).includes(x)))
          fields[key] = 'Pilihan tidak dikenal';
        else clean[q.id] = (q.options ?? []).filter((o) => arr.includes(o)); // urut sesuai opsi, tanpa duplikat
        break;
      }
      case 'scale': {
        const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
        const min = q.scaleMin ?? 1;
        const max = q.scaleMax ?? 5;
        if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max)
          fields[key] = `Pilih angka ${min}–${max}`;
        else clean[q.id] = n;
        break;
      }
      case 'short_text':
      case 'long_text': {
        const max = q.type === 'short_text' ? SHORT_TEXT_MAX : LONG_TEXT_MAX;
        if (typeof v !== 'string') fields[key] = 'Jawaban harus berupa teks';
        else if (v.trim().length > max) fields[key] = `Maksimal ${max} karakter`;
        else clean[q.id] = v.trim();
        break;
      }
    }
  }
  if (Object.keys(fields).length) throw validationError(fields, 'Periksa kembali jawabanmu.');
  return clean;
}

/** POST /survey/:id/responses — kirim jawaban (sekali per formulir). */
export async function submitResponse(
  user: User,
  surveyId: string,
  input: SubmitResponseInput,
  now = new Date(),
) {
  const s = await requireActiveSurvey(surveyId);
  if (user.role !== 'student') throw adminCannotRespond();
  const answers = validateAnswers(s.questions, input.answers);
  const db = getDb();
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(surveyResponses)
      .values({
        surveyId: s.id,
        userId: user.id,
        answers,
        consentAt: now,
        durationSeconds: input.durationSeconds ?? null,
      })
      .onConflictDoNothing({ target: [surveyResponses.surveyId, surveyResponses.userId] })
      .returning();
    if (!row) throw new AppError(409, 'ALREADY_RESPONDED', 'Kamu sudah mengisi formulir ini. Terima kasih!');
    await tx
      .insert(surveyPrompts)
      .values({ surveyId: s.id, userId: user.id, status: 'completed', shownCount: 1 })
      .onConflictDoUpdate({
        target: [surveyPrompts.surveyId, surveyPrompts.userId],
        set: {
          status: 'completed',
          snoozeUntil: null,
          shownCount: sql`greatest(${surveyPrompts.shownCount}, 1)`,
          updatedAt: now,
        },
      });
    return { id: row.id, createdAt: row.createdAt.toISOString() };
  });
}

// ---------------------------------------------------------------- Admin

async function getSurveyRow(id: string): Promise<{ s: Survey; creator: string | null }> {
  const [row] = await getDb()
    .select({ s: surveys, creator: users.name })
    .from(surveys)
    .leftJoin(users, eq(users.id, surveys.createdBy))
    .where(eq(surveys.id, id))
    .limit(1);
  if (!row) throw notFound(SURVEY_NOT_FOUND);
  return row;
}

export async function listSurveys(): Promise<AdminSurveyDto[]> {
  const rows = await getDb()
    .select({ s: surveys, creator: users.name })
    .from(surveys)
    .leftJoin(users, eq(users.id, surveys.createdBy))
    .orderBy(desc(surveys.isActive), desc(surveys.createdAt), desc(surveys.id))
    .limit(200);
  return Promise.all(rows.map((r) => toAdminDto(r.s, r.creator)));
}

export async function getSurvey(id: string): Promise<AdminSurveyDto> {
  const { s, creator } = await getSurveyRow(id);
  return toAdminDto(s, creator);
}

export async function createSurvey(adminId: string, input: CreateSurveyInput): Promise<AdminSurveyDto> {
  const [s] = await getDb()
    .insert(surveys)
    .values({ ...input, isActive: false, createdBy: adminId })
    .returning();
  return getSurvey((s as Survey).id);
}

async function responseCount(surveyId: string): Promise<number> {
  const [r] = await getDb()
    .select({ n: count() })
    .from(surveyResponses)
    .where(eq(surveyResponses.surveyId, surveyId));
  return r?.n ?? 0;
}

/** JSON dengan kunci terurut: jsonb Postgres tidak mempertahankan urutan kunci objek. */
const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
          .join(',')}}`
      : JSON.stringify(v);
const sameQuestions = (a: SurveyQuestion[], b: SurveyQuestion[]) => canonical(a) === canonical(b);

export async function updateSurvey(id: string, input: UpdateSurveyInput): Promise<AdminSurveyDto> {
  const { s } = await getSurveyRow(id);
  const patch: Partial<Survey> = { ...input };
  if (input.questions) {
    if (sameQuestions(input.questions, s.questions)) delete patch.questions;
    else if ((await responseCount(id)) > 0)
      throw new AppError(
        409,
        'SURVEY_LOCKED',
        'Pertanyaan tidak bisa diubah karena sudah ada jawaban masuk. Duplikat formulir untuk membuat versi baru.',
      );
    else if (s.isActive && input.questions.length === 0)
      throw validationError({ questions: 'Formulir aktif harus punya minimal satu pertanyaan' });
  }
  if (Object.keys(patch).length) {
    await getDb()
      .update(surveys)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(surveys.id, id));
  }
  return getSurvey(id);
}

export async function deleteSurvey(id: string, confirmed: boolean): Promise<void> {
  await getSurveyRow(id);
  const n = await responseCount(id);
  if (n > 0 && !confirmed)
    throw new AppError(
      409,
      'CONFIRM_REQUIRED',
      `Formulir ini sudah punya ${n} jawaban. Konfirmasi untuk menghapus formulir beserta semua jawabannya.`,
    );
  await getDb().delete(surveys).where(eq(surveys.id, id));
}

export async function duplicateSurvey(adminId: string, id: string): Promise<AdminSurveyDto> {
  const { s } = await getSurveyRow(id);
  const suffix = ' (salinan)';
  const title =
    s.title.length + suffix.length > 150
      ? `${s.title.slice(0, 150 - suffix.length)}${suffix}`
      : `${s.title}${suffix}`;
  const [copy] = await getDb()
    .insert(surveys)
    .values({
      title,
      description: s.description,
      consentText: s.consentText,
      delaySeconds: s.delaySeconds,
      questions: s.questions,
      isActive: false,
      createdBy: adminId,
    })
    .returning();
  return getSurvey((copy as Survey).id);
}

/** Aktifkan satu formulir; formulir lain otomatis nonaktif (satu transaksi + kunci). */
export async function activateSurvey(id: string): Promise<AdminSurveyDto> {
  const { s } = await getSurveyRow(id);
  if (!s.questions.length)
    throw validationError({ questions: 'Tambahkan minimal satu pertanyaan sebelum mengaktifkan formulir' });
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('campusflow:survey-active'))`);
    await tx
      .update(surveys)
      .set({ isActive: false, updatedAt: new Date() })
      .where(and(eq(surveys.isActive, true), ne(surveys.id, id)));
    await tx.update(surveys).set({ isActive: true, updatedAt: new Date() }).where(eq(surveys.id, id));
  });
  return getSurvey(id);
}

export async function deactivateSurvey(id: string): Promise<AdminSurveyDto> {
  await getSurveyRow(id);
  await getDb().update(surveys).set({ isActive: false, updatedAt: new Date() }).where(eq(surveys.id, id));
  return getSurvey(id);
}

// ---------------------------------------------------------------- Hasil

type QuestionSummary =
  | {
      id: string;
      type: 'single' | 'multiple';
      label: string;
      answered: number;
      counts: Record<string, number>;
      percentages: Record<string, number>;
    }
  | {
      id: string;
      type: 'scale';
      label: string;
      answered: number;
      average: number | null;
      distribution: Record<string, number>;
      minLabel?: string;
      maxLabel?: string;
    }
  | { id: string; type: 'short_text' | 'long_text'; label: string; answered: number; samples: string[] };

function summarizeQuestion(q: SurveyQuestion, answers: SurveyAnswers[]): QuestionSummary {
  const values = answers.map((a) => a[q.id]).filter((v): v is SurveyAnswerValue => !isEmptyAnswer(v));
  const answered = values.length;
  if (q.type === 'single' || q.type === 'multiple') {
    const counts: Record<string, number> = Object.fromEntries((q.options ?? []).map((o) => [o, 0]));
    for (const v of values)
      for (const o of Array.isArray(v) ? v : [v]) if (String(o) in counts) counts[String(o)]! += 1;
    const percentages = Object.fromEntries(Object.entries(counts).map(([o, n]) => [o, percent(n, answered)]));
    return { id: q.id, type: q.type, label: q.label, answered, counts, percentages };
  }
  if (q.type === 'scale') {
    const min = q.scaleMin ?? 1;
    const max = q.scaleMax ?? 5;
    const distribution: Record<string, number> = {};
    for (let i = min; i <= max; i++) distribution[String(i)] = 0;
    let sum = 0;
    for (const v of values) {
      const n = Number(v);
      if (String(n) in distribution) {
        distribution[String(n)]! += 1;
        sum += n;
      }
    }
    return {
      id: q.id,
      type: 'scale',
      label: q.label,
      answered,
      average: answered ? Math.round((sum / answered) * 100) / 100 : null,
      distribution,
      ...(q.minLabel ? { minLabel: q.minLabel } : {}),
      ...(q.maxLabel ? { maxLabel: q.maxLabel } : {}),
    };
  }
  // answers diurutkan terbaru dulu → samples = 10 jawaban teks terbaru
  return { id: q.id, type: q.type, label: q.label, answered, samples: values.slice(0, 10).map(String) };
}

export async function surveySummary(id: string) {
  const { s } = await getSurveyRow(id);
  const rows = await getDb()
    .select({ answers: surveyResponses.answers, duration: surveyResponses.durationSeconds })
    .from(surveyResponses)
    .where(eq(surveyResponses.surveyId, id))
    .orderBy(desc(surveyResponses.createdAt), desc(surveyResponses.id));
  const counts = await surveyCounts(id);
  const durations = rows.map((r) => r.duration).filter((d): d is number => typeof d === 'number');
  return {
    survey: { id: s.id, title: s.title, isActive: s.isActive },
    ...counts,
    avgDurationSeconds: durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : null,
    questions: s.questions.map((q) =>
      summarizeQuestion(
        q,
        rows.map((r) => r.answers),
      ),
    ),
  };
}

const responseSelect = {
  r: surveyResponses,
  name: users.name,
  nim: users.nim,
  email: users.email,
  classGroup: users.classGroup,
  studyProgram: users.studyProgram,
  semester: users.semester,
};
type ResponseRow = {
  r: typeof surveyResponses.$inferSelect;
  name: string;
  nim: string | null;
  email: string;
  classGroup: string | null;
  studyProgram: string | null;
  semester: number | null;
};

const toResponseDto = (row: ResponseRow) => ({
  id: row.r.id,
  user: { name: row.name, nim: row.nim, classGroup: row.classGroup, studyProgram: row.studyProgram },
  createdAt: row.r.createdAt.toISOString(),
  durationSeconds: row.r.durationSeconds,
  answers: row.r.answers,
});

export async function listResponses(id: string, q: { q?: string | undefined; page: number }) {
  await getSurveyRow(id);
  const conds: SQL[] = [eq(surveyResponses.surveyId, id)];
  if (q.q) {
    const p = `%${escapeLike(q.q)}%`;
    conds.push(or(ilike(users.name, p), ilike(users.nim, p)) as SQL);
  }
  const where = and(...conds);
  const db = getDb();
  const rows = await db
    .select(responseSelect)
    .from(surveyResponses)
    .innerJoin(users, eq(users.id, surveyResponses.userId))
    .where(where)
    .orderBy(desc(surveyResponses.createdAt), desc(surveyResponses.id))
    .limit(RESPONSES_PAGE_SIZE)
    .offset((q.page - 1) * RESPONSES_PAGE_SIZE);
  const [total] = await db
    .select({ n: count() })
    .from(surveyResponses)
    .innerJoin(users, eq(users.id, surveyResponses.userId))
    .where(where);
  return {
    items: rows.map(toResponseDto),
    total: total?.n ?? 0,
    page: q.page,
    pageSize: RESPONSES_PAGE_SIZE,
  };
}

export async function getResponse(surveyId: string, responseId: string) {
  const [row] = await getDb()
    .select(responseSelect)
    .from(surveyResponses)
    .innerJoin(users, eq(users.id, surveyResponses.userId))
    .where(and(eq(surveyResponses.surveyId, surveyId), eq(surveyResponses.id, responseId)))
    .limit(1);
  if (!row) throw notFound(RESPONSE_NOT_FOUND);
  return toResponseDto(row);
}

/** Hapus satu jawaban (mis. data uji). Status prompt user ikut direset agar ia bisa mengisi lagi. */
export async function deleteResponse(surveyId: string, responseId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    const [row] = await tx
      .delete(surveyResponses)
      .where(and(eq(surveyResponses.surveyId, surveyId), eq(surveyResponses.id, responseId)))
      .returning({ userId: surveyResponses.userId });
    if (!row) throw notFound(RESPONSE_NOT_FOUND);
    await tx
      .delete(surveyPrompts)
      .where(and(eq(surveyPrompts.surveyId, surveyId), eq(surveyPrompts.userId, row.userId)));
  });
}

function answerCell(q: SurveyQuestion, v: SurveyAnswerValue | undefined): CsvCell {
  if (isEmptyAnswer(v)) return '';
  if (Array.isArray(v)) return v.join('; ');
  if (q.type === 'scale') return Number(v);
  return String(v);
}

/** Baris CSV formulir (§5). Mode anonim: tanpa nama/NIM/email, ID diganti R001, R002, … */
export async function exportRows(id: string, anonymous: boolean) {
  const { s } = await getSurveyRow(id);
  const rows = await getDb()
    .select(responseSelect)
    .from(surveyResponses)
    .innerJoin(users, eq(users.id, surveyResponses.userId))
    .where(eq(surveyResponses.surveyId, id))
    .orderBy(asc(surveyResponses.createdAt), asc(surveyResponses.id));
  const qHeaders = s.questions.map((q, i) => `Q${i + 1}. ${q.label}`);
  const header = anonymous
    ? [
        'response_id',
        'submitted_at',
        'duration_seconds',
        'class_group',
        'study_program',
        'semester',
        ...qHeaders,
      ]
    : [
        'response_id',
        'submitted_at',
        'duration_seconds',
        'name',
        'nim',
        'email',
        'class_group',
        'study_program',
        'semester',
        ...qHeaders,
      ];
  const data: CsvCell[][] = rows.map((row, i) => {
    const answers = s.questions.map((q) => answerCell(q, row.r.answers[q.id]));
    const meta: CsvCell[] = [
      anonymous ? `R${String(i + 1).padStart(3, '0')}` : row.r.id,
      formatLocalDateTime(row.r.createdAt),
      row.r.durationSeconds ?? '',
    ];
    const ident: CsvCell[] = anonymous ? [] : [row.name, row.nim, row.email];
    return [...meta, ...ident, row.classGroup ?? '', row.studyProgram ?? '', row.semester ?? '', ...answers];
  });
  return { survey: s, header, rows: data };
}
