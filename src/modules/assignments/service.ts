import { asc, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Logger } from 'pino';
import { getDb } from '../../db/client.js';
import {
  assignments,
  assignmentTargets,
  notifications,
  tasks,
  users,
  type Assignment,
  type Notification,
  type Task,
} from '../../db/schema.js';
import { formatLocalDateTime } from '../../lib/csv.js';
import { notFound } from '../../lib/errors.js';
import { logger as defaultLogger } from '../../lib/logger.js';
import { formatDueShort } from '../../lib/time.js';
import { deliverNotifications } from '../notifications/scheduler.js';
import type { CreateAssignmentInput, TargetInput, UpdateAssignmentInput } from './schemas.js';

export const ASSIGNMENT_NOT_FOUND = 'Penugasan tidak ditemukan.';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type DbLike = ReturnType<typeof getDb> | Tx;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Kondisi SQL "user u cocok dengan target" untuk mahasiswa aktif (alias tabel users = u). */
function targetCondition(target: TargetInput, assignmentId?: string): SQL {
  switch (target.type) {
    case 'all':
      return sql`true`;
    case 'class_group':
      return sql`u.class_group = ${target.value}`;
    case 'study_program':
      return sql`lower(trim(u.study_program)) = lower(trim(${target.value}))`;
    case 'users':
      return assignmentId
        ? sql`u.id in (select user_id from assignment_targets where assignment_id = ${assignmentId})`
        : sql`u.id in (${sql.join(
            target.userIds.map((id) => sql`${id}::uuid`),
            sql`, `,
          )})`;
  }
}

const STUDENT = sql`u.role = 'student' and u.is_active`;

/** Jumlah mahasiswa aktif yang akan menerima penugasan dengan target ini. */
export async function previewRecipients(target: TargetInput): Promise<number> {
  const res = await getDb().execute<{ n: number }>(
    sql`select count(*)::int as n from users u where ${STUDENT} and ${targetCondition(target)}`,
  );
  return res.rows[0]?.n ?? 0;
}

type InsertedTaskRow = {
  id: string;
  user_id: string;
  title: string;
  course: string;
  due_at: Date | string;
  timezone: string;
};

/** Buat notifikasi in-app `assignment_new` untuk tugas yang baru dibuat (dedupe per tugas). */
async function createAssignmentNotifications(db: DbLike, rows: InsertedTaskRow[]): Promise<Notification[]> {
  if (!rows.length) return [];
  return db
    .insert(notifications)
    .values(
      rows.map((r) => ({
        userId: r.user_id,
        taskId: r.id,
        kind: 'assignment_new' as const,
        dueAtSnapshot: new Date(r.due_at),
        dedupeKey: `assignment_new:${r.id}`,
        title: clip(`Tugas baru dari Admin: ${r.title}`, 120),
        body: clip(`${r.course} · Deadline ${formatDueShort(new Date(r.due_at), r.timezone)}`, 300),
        url: `/#tasks?focus=${r.id}`,
      })),
    )
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning();
}

/** Kirim push setelah commit; tidak menahan respons API. */
function pushInBackground(rows: Notification[], log: Logger = defaultLogger): Promise<number> {
  if (!rows.length) return Promise.resolve(0);
  return deliverNotifications(rows, log).catch((err: unknown) => {
    log.error({ err }, 'gagal mengirim push penugasan');
    return 0;
  });
}

/** Salin penugasan ke tasks untuk semua user yang cocok (ON CONFLICT DO NOTHING) + notifikasi. */
async function fanOut(tx: Tx, a: Assignment, target: TargetInput): Promise<Notification[]> {
  const res = await tx.execute<InsertedTaskRow>(sql`
    with inserted as (
      insert into tasks (user_id, title, course, description, due_at, priority, assignment_id)
      select u.id, ${a.title}, ${a.course}, ${a.description}, ${a.dueAt}, ${a.priority}, ${a.id}
      from users u
      where ${STUDENT} and ${targetCondition(target, a.id)}
      on conflict (assignment_id, user_id) do nothing
      returning id, user_id, title, course, due_at
    )
    select i.*, u.timezone from inserted i join users u on u.id = i.user_id`);
  return createAssignmentNotifications(tx, res.rows);
}

export interface CreateResult {
  assignment: Assignment;
  recipients: number;
  /** Selesai saat semua push terkirim (untuk test); API tidak menunggu. */
  delivery: Promise<number>;
}

export async function createAssignment(
  adminId: string,
  input: CreateAssignmentInput,
  log?: Logger,
): Promise<CreateResult> {
  const { target, ...content } = input;
  const { assignment, notes } = await getDb().transaction(async (tx) => {
    const [a] = await tx
      .insert(assignments)
      .values({
        ...content,
        createdBy: adminId,
        targetType: target.type,
        targetValue: target.type === 'class_group' || target.type === 'study_program' ? target.value : null,
      })
      .returning();
    if (!a) throw new Error('gagal membuat penugasan');
    if (target.type === 'users') {
      await tx
        .insert(assignmentTargets)
        .values(target.userIds.map((userId) => ({ assignmentId: a.id, userId })));
    }
    return { assignment: a, notes: await fanOut(tx, a, target) };
  });
  return { assignment, recipients: notes.length, delivery: pushInBackground(notes, log) };
}

/**
 * Tambahkan tugas dari penugasan yang cocok (semua / kelas / prodi) dan deadline-nya belum lewat
 * untuk user ini, bila belum punya. Tidak menghapus tugas lama bila kelas/prodi berubah.
 */
export async function syncAssignmentsForUser(
  userId: string,
  now = new Date(),
  log?: Logger,
): Promise<{ added: number; delivery: Promise<number> }> {
  const notes = await getDb().transaction(async (tx) => {
    const res = await tx.execute<InsertedTaskRow>(sql`
      with inserted as (
        insert into tasks (user_id, title, course, description, due_at, priority, assignment_id)
        select u.id, a.title, a.course, a.description, a.due_at, a.priority, a.id
        from assignments a join users u on u.id = ${userId}
        where ${STUDENT} and a.due_at > ${now} and (
          a.target_type = 'all'
          or (a.target_type = 'class_group' and a.target_value = u.class_group)
          or (a.target_type = 'study_program' and lower(trim(a.target_value)) = lower(trim(u.study_program)))
        )
        on conflict (assignment_id, user_id) do nothing
        returning id, user_id, title, course, due_at
      )
      select i.*, u.timezone from inserted i join users u on u.id = i.user_id`);
    return createAssignmentNotifications(tx, res.rows);
  });
  return { added: notes.length, delivery: pushInBackground(notes, log) };
}

/** Seperti syncAssignmentsForUser, tetapi kegagalan hanya dicatat (dipakai setelah data user tersimpan). */
export async function syncAssignmentsSafely(userId: string, log: Logger = defaultLogger): Promise<void> {
  try {
    await syncAssignmentsForUser(userId, new Date(), log);
  } catch (err) {
    log.error({ err, userId }, 'gagal menyinkronkan penugasan');
  }
}

export interface ProgressCounts {
  total: number;
  todo: number;
  doing: number;
  done: number;
}

export interface AssignmentDto {
  id: string;
  title: string;
  course: string;
  description: string | null;
  dueAt: string;
  priority: Assignment['priority'];
  target: { type: Assignment['targetType']; value: string | null };
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  progress: ProgressCounts & { percentDone: number };
}

function toDto(a: Assignment, createdByName: string | null, p: ProgressCounts): AssignmentDto {
  return {
    id: a.id,
    title: a.title,
    course: a.course,
    description: a.description,
    dueAt: a.dueAt.toISOString(),
    priority: a.priority,
    target: { type: a.targetType, value: a.targetValue },
    createdByName,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    progress: { ...p, percentDone: p.total ? Math.round((p.done / p.total) * 100) : 0 },
  };
}

async function progressFor(ids: string[]): Promise<Map<string, ProgressCounts>> {
  const map = new Map<string, ProgressCounts>();
  if (!ids.length) return map;
  const rows = await getDb()
    .select({
      id: tasks.assignmentId,
      total: sql<number>`count(*)::int`,
      todo: sql<number>`count(*) filter (where ${tasks.status} = 'todo')::int`,
      doing: sql<number>`count(*) filter (where ${tasks.status} = 'doing')::int`,
      done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
    })
    .from(tasks)
    .where(inArray(tasks.assignmentId, ids))
    .groupBy(tasks.assignmentId);
  for (const r of rows)
    map.set(r.id as string, { total: r.total, todo: r.todo, doing: r.doing, done: r.done });
  return map;
}

const EMPTY: ProgressCounts = { total: 0, todo: 0, doing: 0, done: 0 };

export async function listAssignments(): Promise<AssignmentDto[]> {
  const rows = await getDb()
    .select({ a: assignments, creator: users.name })
    .from(assignments)
    .leftJoin(users, eq(users.id, assignments.createdBy))
    .orderBy(desc(assignments.createdAt), desc(assignments.id))
    .limit(500);
  const progress = await progressFor(rows.map((r) => r.a.id));
  return rows.map((r) => toDto(r.a, r.creator, progress.get(r.a.id) ?? EMPTY));
}

async function getAssignmentRow(id: string): Promise<{ a: Assignment; creator: string | null }> {
  const [row] = await getDb()
    .select({ a: assignments, creator: users.name })
    .from(assignments)
    .leftJoin(users, eq(users.id, assignments.createdBy))
    .where(eq(assignments.id, id))
    .limit(1);
  if (!row) throw notFound(ASSIGNMENT_NOT_FOUND);
  return row;
}

export interface RecipientDto {
  userId: string;
  name: string;
  nim: string;
  email: string;
  classGroup: string | null;
  studyProgram: string | null;
  taskId: string;
  status: Task['status'];
  completedAt: string | null;
}

async function recipientsOf(id: string): Promise<RecipientDto[]> {
  const rows = await getDb()
    .select({ t: tasks, u: users })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.userId))
    .where(eq(tasks.assignmentId, id))
    .orderBy(asc(users.name), asc(users.nim));
  return rows.map(({ t, u }) => ({
    userId: u.id,
    name: u.name,
    nim: u.nim,
    email: u.email,
    classGroup: u.classGroup,
    studyProgram: u.studyProgram,
    taskId: t.id,
    status: t.status,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
  }));
}

export async function getAssignment(
  id: string,
): Promise<{ assignment: AssignmentDto; recipients: RecipientDto[] }> {
  const { a, creator } = await getAssignmentRow(id);
  const progress = await progressFor([id]);
  return { assignment: toDto(a, creator, progress.get(id) ?? EMPTY), recipients: await recipientsOf(id) };
}

/** Ubah konten penugasan dan salin ke semua tugas turunannya (status tidak disentuh). */
export async function updateAssignment(id: string, input: UpdateAssignmentInput): Promise<AssignmentDto> {
  const patch = Object.fromEntries(
    Object.entries(input).filter(([, v]) => v !== undefined),
  ) as Partial<Assignment>;
  if (Object.keys(patch).length) {
    await getDb().transaction(async (tx) => {
      const [a] = await tx.update(assignments).set(patch).where(eq(assignments.id, id)).returning();
      if (!a) throw notFound(ASSIGNMENT_NOT_FOUND);
      await tx
        .update(tasks)
        .set({
          title: a.title,
          course: a.course,
          description: a.description,
          dueAt: a.dueAt,
          priority: a.priority,
        })
        .where(eq(tasks.assignmentId, id));
    });
  }
  return (await getAssignment(id)).assignment;
}

/** Hapus penugasan beserta tugas turunan (cascade) dan notifikasi terkait tugas-tugas itu. */
export async function deleteAssignment(id: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    await tx
      .delete(notifications)
      .where(
        inArray(
          notifications.taskId,
          tx.select({ id: tasks.id }).from(tasks).where(eq(tasks.assignmentId, id)),
        ),
      );
    const res = await tx.delete(assignments).where(eq(assignments.id, id)).returning({ id: assignments.id });
    if (!res.length) throw notFound(ASSIGNMENT_NOT_FOUND);
  });
}

export const STATUS_LABEL_ID: Record<Task['status'], string> = {
  todo: 'Belum dikerjakan',
  doing: 'Sedang dikerjakan',
  done: 'Selesai',
};

/** Baris rekap untuk ekspor CSV. */
export async function recapRows(
  id: string,
): Promise<{ assignment: AssignmentDto; header: string[]; rows: string[][] }> {
  const { assignment, recipients } = await getAssignment(id);
  const header = ['name', 'nim', 'email', 'class_group', 'study_program', 'status', 'completed_at'];
  const rows = recipients.map((r) => [
    r.name,
    r.nim,
    r.email,
    r.classGroup ?? '',
    r.studyProgram ?? '',
    STATUS_LABEL_ID[r.status],
    formatLocalDateTime(r.completedAt ? new Date(r.completedAt) : null),
  ]);
  return { assignment, header, rows };
}

/** Info pembuat untuk tugas-tugas ber-assignment (dipakai modul tasks). */
export async function assignmentCreators(ids: string[]): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const unique = [...new Set(ids)];
  if (!unique.length) return map;
  const rows = await getDb()
    .select({ id: assignments.id, name: users.name })
    .from(assignments)
    .leftJoin(users, eq(users.id, assignments.createdBy))
    .where(inArray(assignments.id, unique));
  for (const r of rows) map.set(r.id, r.name);
  return map;
}
