import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  ilike,
  isNotNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import {
  assignments,
  sessions,
  surveyPrompts,
  surveyResponses,
  surveys,
  users,
  type User,
} from '../../db/schema.js';
import { AppError, notFound } from '../../lib/errors.js';
import { DAY_MS } from '../../lib/time.js';
import { syncAssignmentsSafely } from '../assignments/service.js';
import { deleteUserSessions } from '../auth/session.js';

export const USER_NOT_FOUND = 'Pengguna tidak ditemukan.';
export const PAGE_SIZE = 20;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export interface AdminUserDto {
  id: string;
  name: string;
  nim: string;
  email: string;
  classGroup: string | null;
  studyProgram: string | null;
  semester: number | null;
  role: User['role'];
  isActive: boolean;
  createdAt: string;
}

export function toAdminUserDto(u: User): AdminUserDto {
  return {
    id: u.id,
    name: u.name,
    nim: u.nim,
    email: u.email,
    classGroup: u.classGroup,
    studyProgram: u.studyProgram,
    semester: u.semester,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt.toISOString(),
  };
}

/** Persentase dengan 1 angka desimal; 0 bila penyebut 0. */
export const percent = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0;

export interface SurveyCounts {
  shown: number;
  completed: number;
  dismissed: number;
  snoozed: number;
  responseRate: number;
}

/** Hitungan prompt/jawaban sebuah formulir. "Tampil" = user yang pernah melihat popup/formulir. */
export async function surveyCounts(surveyId: string): Promise<SurveyCounts> {
  const db = getDb();
  const [p] = await db
    .select({
      shown: sql<number>`count(*) filter (where ${surveyPrompts.shownCount} > 0)::int`,
      dismissed: sql<number>`count(*) filter (where ${surveyPrompts.status} = 'dismissed')::int`,
      snoozed: sql<number>`count(*) filter (where ${surveyPrompts.status} = 'snoozed')::int`,
    })
    .from(surveyPrompts)
    .where(eq(surveyPrompts.surveyId, surveyId));
  const [r] = await db
    .select({ n: count() })
    .from(surveyResponses)
    .where(eq(surveyResponses.surveyId, surveyId));
  const completed = r?.n ?? 0;
  const shown = Math.max(p?.shown ?? 0, completed);
  return {
    shown,
    completed,
    dismissed: p?.dismissed ?? 0,
    snoozed: p?.snoozed ?? 0,
    responseRate: percent(completed, shown),
  };
}

export async function adminStats(now = new Date()) {
  const db = getDb();
  const [students] = await db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.role, 'student'), eq(users.isActive, true)));
  const [active] = await db
    .select({ n: countDistinct(sessions.userId) })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(gte(sessions.lastSeenAt, new Date(now.getTime() - 7 * DAY_MS)), eq(users.role, 'student')));
  const [asg] = await db.select({ n: count() }).from(assignments);
  const [survey] = await db
    .select({ id: surveys.id, title: surveys.title })
    .from(surveys)
    .where(eq(surveys.isActive, true))
    .limit(1);
  let activeSurvey = null;
  if (survey) {
    const c = await surveyCounts(survey.id);
    activeSurvey = {
      id: survey.id,
      title: survey.title,
      responses: c.completed,
      responseRate: c.responseRate,
    };
  }
  return { students: students?.n ?? 0, activeLast7d: active?.n ?? 0, assignments: asg?.n ?? 0, activeSurvey };
}

/** Nilai unik kelas & prodi dari mahasiswa aktif (untuk dropdown target penugasan & filter). */
export async function adminOptions() {
  const db = getDb();
  const base = and(eq(users.role, 'student'), eq(users.isActive, true));
  const classRows = await db
    .selectDistinct({ v: users.classGroup })
    .from(users)
    .where(and(base, isNotNull(users.classGroup)))
    .orderBy(asc(users.classGroup));
  const progRows = await db
    .selectDistinct({ v: sql<string>`trim(${users.studyProgram})` })
    .from(users)
    .where(and(base, isNotNull(users.studyProgram), ne(sql`trim(${users.studyProgram})`, '')))
    .orderBy(sql`trim(${users.studyProgram})`);
  return {
    classGroups: classRows.map((r) => r.v as string),
    studyPrograms: [...new Set(progRows.map((r) => r.v))],
  };
}

export const listUsersQuery = z.object({
  q: z.string().trim().max(100, 'Kata kunci terlalu panjang').optional(),
  classGroup: z.string().trim().max(30).optional(),
  studyProgram: z.string().trim().max(100).optional(),
  role: z.enum(['student', 'admin'], { error: 'Peran harus student atau admin' }).optional(),
  page: z.coerce.number({ error: 'Halaman harus angka' }).int().min(1).max(10_000).default(1),
});
export type ListUsersQuery = z.output<typeof listUsersQuery>;

export async function listUsers(q: ListUsersQuery) {
  const conds: SQL[] = [];
  if (q.q) {
    const p = `%${escapeLike(q.q)}%`;
    conds.push(or(ilike(users.name, p), ilike(users.nim, p), ilike(users.email, p)) as SQL);
  }
  if (q.classGroup) conds.push(eq(users.classGroup, q.classGroup.toUpperCase()));
  if (q.studyProgram) conds.push(sql`lower(trim(${users.studyProgram})) = lower(${q.studyProgram})`);
  if (q.role) conds.push(eq(users.role, q.role));
  const where = conds.length ? and(...conds) : undefined;
  const db = getDb();
  const rows = await db
    .select()
    .from(users)
    .where(where)
    .orderBy(desc(users.role), asc(users.name), asc(users.id))
    .limit(PAGE_SIZE)
    .offset((q.page - 1) * PAGE_SIZE);
  const [total] = await db.select({ n: count() }).from(users).where(where);
  return { items: rows.map(toAdminUserDto), total: total?.n ?? 0, page: q.page, pageSize: PAGE_SIZE };
}

export const patchUserSchema = z
  .object({
    role: z.enum(['student', 'admin'], { error: 'Peran harus student atau admin' }).optional(),
    isActive: z.boolean({ error: 'Status aktif harus true/false' }).optional(),
  })
  .strict();
export type PatchUserInput = z.output<typeof patchUserSchema>;

/**
 * Ubah peran / status aktif user. Admin tidak boleh menurunkan atau menonaktifkan dirinya sendiri,
 * dan selalu harus tersisa minimal satu admin aktif. Menonaktifkan → semua sesi user dihapus.
 */
export async function patchUser(actorId: string, targetId: string, input: PatchUserInput): Promise<User> {
  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    // Kunci global sederhana agar dua admin tidak saling menurunkan bersamaan.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('campusflow:admin-roles'))`);
    const [target] = await tx.select().from(users).where(eq(users.id, targetId)).limit(1);
    if (!target) throw notFound(USER_NOT_FOUND);
    const nextRole = input.role ?? target.role;
    const nextActive = input.isActive ?? target.isActive;
    const losesAdmin = target.role === 'admin' && target.isActive && (nextRole !== 'admin' || !nextActive);
    if (targetId === actorId && losesAdmin) {
      throw new AppError(409, 'CONFLICT', 'Kamu tidak bisa menurunkan atau menonaktifkan akunmu sendiri.');
    }
    if (losesAdmin) {
      const [others] = await tx
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true), ne(users.id, targetId)));
      if (!others?.n) throw new AppError(409, 'CONFLICT', 'Minimal harus ada satu admin aktif.');
    }
    if (nextRole === target.role && nextActive === target.isActive) return target;
    const [u] = await tx
      .update(users)
      .set({ role: nextRole, isActive: nextActive })
      .where(eq(users.id, targetId))
      .returning();
    return u as User;
  });
  if (!updated.isActive) await deleteUserSessions(updated.id);
  else if (updated.role === 'student') await syncAssignmentsSafely(updated.id);
  return updated;
}
