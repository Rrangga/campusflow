import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Logger } from 'pino';
import { getDb, type DbLike, type Tx } from '../../db/client.js';
import {
  assignments,
  notifications,
  tasks,
  type Assignment,
  type Notification,
  type Task,
} from '../../db/schema.js';
import { logger as defaultLogger } from '../../lib/logger.js';
import { formatDueShort } from '../../lib/time.js';
import { insertNotifications, pushInBackground } from '../notifications/notify.js';

export type AssignmentContent = Pick<Assignment, 'title' | 'course' | 'description' | 'dueAt' | 'priority'>;

type InsertedTaskRow = {
  id: string;
  user_id: string;
  title: string;
  course: string;
  due_at: Date | string;
  timezone: string;
};

/** Notifikasi in-app `assignment_new` untuk tugas yang baru dibuat (dedupe per tugas). */
function notifyNewTasks(db: DbLike, rows: InsertedTaskRow[]): Promise<Notification[]> {
  return insertNotifications(
    db,
    rows.map((r) => ({
      userId: r.user_id,
      taskId: r.id,
      kind: 'assignment_new' as const,
      dueAtSnapshot: new Date(r.due_at),
      dedupeKey: `assignment_new:${r.id}`,
      title: `Tugas baru · ${r.course}: ${r.title}`,
      body: `Deadline ${formatDueShort(new Date(r.due_at), r.timezone)}`,
      url: `/#tasks?focus=${r.id}`,
    })),
  );
}

/**
 * Buat penugasan kelas dan salin ke `tasks` semua anggota aktif dalam satu INSERT … SELECT.
 * Pemanggil mengirim push (`pushInBackground`) setelah transaksinya selesai.
 */
export async function createClassAssignment(
  tx: Tx,
  ref: { classId: string; courseId: string; postId: string; createdBy: string },
  content: AssignmentContent,
): Promise<{ assignment: Assignment; notes: Notification[] }> {
  const [a] = await tx
    .insert(assignments)
    .values({ ...content, ...ref, targetType: 'class' })
    .returning();
  if (!a) throw new Error('gagal membuat penugasan');
  const res = await tx.execute<InsertedTaskRow>(sql`
    with inserted as (
      insert into tasks (user_id, title, course, description, due_at, priority, assignment_id)
      select m.user_id, ${a.title}, ${a.course}, ${a.description}, ${a.dueAt}, ${a.priority}, ${a.id}
      from class_members m
      where m.class_id = ${ref.classId} and m.status = 'active'
      on conflict (assignment_id, user_id) do nothing
      returning id, user_id, title, course, due_at
    )
    select i.*, u.timezone from inserted i join users u on u.id = i.user_id`);
  return { assignment: a, notes: await notifyNewTasks(tx, res.rows) };
}

/**
 * Tambahkan tugas dari penugasan kelas yang diikuti user (anggota aktif) dan deadline-nya belum
 * lewat, bila belum ia punya. Dipanggil setelah bergabung atau disetujui kosma.
 */
export async function syncClassAssignmentsForUser(
  userId: string,
  now = new Date(),
  log?: Logger,
): Promise<{ added: number; delivery: Promise<number> }> {
  const notes = await getDb().transaction(async (tx) => {
    const res = await tx.execute<InsertedTaskRow>(sql`
      with inserted as (
        insert into tasks (user_id, title, course, description, due_at, priority, assignment_id)
        select m.user_id, a.title, a.course, a.description, a.due_at, a.priority, a.id
        from assignments a
        join class_members m on m.class_id = a.class_id and m.status = 'active'
        where m.user_id = ${userId} and a.due_at > ${now}
        on conflict (assignment_id, user_id) do nothing
        returning id, user_id, title, course, due_at
      )
      select i.*, u.timezone from inserted i join users u on u.id = i.user_id`);
    return notifyNewTasks(tx, res.rows);
  });
  return { added: notes.length, delivery: pushInBackground(notes, log) };
}

/** Seperti di atas, tetapi kegagalan hanya dicatat (keanggotaan sudah tersimpan). */
export async function syncClassAssignmentsSafely(userId: string, log: Logger = defaultLogger): Promise<void> {
  try {
    await syncClassAssignmentsForUser(userId, new Date(), log);
  } catch (err) {
    log.error({ err, userId }, 'gagal menyinkronkan penugasan kelas');
  }
}

/** Ubah isi penugasan dan salin ke semua tugas turunannya (status tidak disentuh). */
export async function updateClassAssignment(
  tx: Tx,
  id: string,
  patch: Partial<AssignmentContent>,
): Promise<Assignment | undefined> {
  if (!Object.keys(patch).length) {
    const [a] = await tx.select().from(assignments).where(eq(assignments.id, id)).limit(1);
    return a;
  }
  const [a] = await tx.update(assignments).set(patch).where(eq(assignments.id, id)).returning();
  if (a) {
    const { title, course, description, dueAt, priority } = a;
    await tx
      .update(tasks)
      .set({ title, course, description, dueAt, priority })
      .where(eq(tasks.assignmentId, id));
  }
  return a;
}

/** Hapus penugasan yang cocok; tugas turunan ikut terhapus (cascade) beserta notifikasinya. */
export async function deleteAssignments(tx: Tx, where: SQL): Promise<void> {
  const derived = tx
    .select({ id: tasks.id })
    .from(tasks)
    .innerJoin(assignments, eq(assignments.id, tasks.assignmentId))
    .where(where);
  await tx.delete(notifications).where(inArray(notifications.taskId, derived));
  await tx.delete(assignments).where(where);
}

export const deleteClassAssignment = (tx: Tx, id: string) => deleteAssignments(tx, eq(assignments.id, id));

/** Hapus tugas turunan kelas milik satu user (keluar atau dikeluarkan). Tugas pribadi tetap. */
export async function removeClassTasks(tx: Tx, classId: string, userId: string): Promise<void> {
  const ofClass = and(
    eq(tasks.userId, userId),
    inArray(
      tasks.assignmentId,
      tx.select({ id: assignments.id }).from(assignments).where(eq(assignments.classId, classId)),
    ),
  );
  const derived = tx.select({ id: tasks.id }).from(tasks).where(ofClass);
  await tx.delete(notifications).where(inArray(notifications.taskId, derived));
  await tx.delete(tasks).where(ofClass);
}

export interface ProgressCounts {
  total: number;
  todo: number;
  doing: number;
  done: number;
}

const countStatus = (status: Task['status']) =>
  sql<number>`count(*) filter (where ${tasks.status} = ${status})::int`;

/** Progres agregat per penugasan. Status per nama sengaja tidak tersedia. */
export async function progressFor(ids: string[]): Promise<Map<string, ProgressCounts>> {
  const map = new Map<string, ProgressCounts>(
    ids.map((id) => [id, { total: 0, todo: 0, doing: 0, done: 0 }]),
  );
  if (!ids.length) return map;
  const rows = await getDb()
    .select({
      id: tasks.assignmentId,
      total: sql<number>`count(*)::int`,
      todo: countStatus('todo'),
      doing: countStatus('doing'),
      done: countStatus('done'),
    })
    .from(tasks)
    .where(inArray(tasks.assignmentId, ids))
    .groupBy(tasks.assignmentId);
  for (const { id, ...counts } of rows) map.set(id as string, counts);
  return map;
}
