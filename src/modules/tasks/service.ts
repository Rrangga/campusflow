import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { assignments, classCourses, classes, tasks, users, type Task } from '../../db/schema.js';
import { AppError, notFound } from '../../lib/errors.js';
import { topFocus } from '../../lib/priority.js';
import { DAY_MS, addDays, startOfLocalDate } from '../../lib/time.js';
import type { CreateTaskInput, ListTasksQuery, UpdateTaskInput } from './schemas.js';
import { escapeLike } from '../../lib/sql.js';

export const TASK_NOT_FOUND = 'Tugas tidak ditemukan.';
export const ASSIGNED_READONLY_MESSAGE = 'Tugas dari kelas tidak bisa diubah atau dihapus';

const assignedReadonly = () => new AppError(403, 'ASSIGNED_TASK_READONLY', ASSIGNED_READONLY_MESSAGE);

export interface TaskAssignment {
  id: string;
  source: 'class';
  className: string;
  courseName: string;
  classId: string;
  courseId: string;
  postId: string | null;
  createdByName: string | null;
}

export interface TaskDto {
  id: string;
  title: string;
  course: string;
  description: string | null;
  dueAt: string;
  priority: Task['priority'];
  status: Task['status'];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Tugas dari penugasan kelas (read-only kecuali status). */
  assignment: TaskAssignment | null;
}

/** Asal kelas untuk setiap assignment_id (satu query per daftar). */
export async function assignmentSources(rows: Task[]): Promise<Map<string, TaskAssignment>> {
  const ids = [...new Set(rows.map((t) => t.assignmentId).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Map();
  const found = await getDb()
    .select({
      id: assignments.id,
      className: classes.name,
      courseName: classCourses.name,
      classId: classes.id,
      courseId: classCourses.id,
      postId: assignments.postId,
      createdByName: users.name,
    })
    .from(assignments)
    .innerJoin(classes, eq(classes.id, assignments.classId))
    .innerJoin(classCourses, eq(classCourses.id, assignments.courseId))
    .leftJoin(users, eq(users.id, assignments.createdBy))
    .where(inArray(assignments.id, ids));
  return new Map(found.map((r) => [r.id, { source: 'class' as const, ...r }]));
}

/** Ubah banyak tugas ke DTO beserta info penugasan. */
export async function toTaskDtos(rows: Task[]): Promise<TaskDto[]> {
  const sources = await assignmentSources(rows);
  return rows.map((t) => toTaskDto(t, sources));
}

export async function toTaskDtoAsync(t: Task): Promise<TaskDto> {
  return (await toTaskDtos([t]))[0] as TaskDto;
}

export function toTaskDto(t: Task, sources: Map<string, TaskAssignment> = new Map()): TaskDto {
  return {
    id: t.id,
    title: t.title,
    course: t.course,
    description: t.description,
    dueAt: t.dueAt.toISOString(),
    priority: t.priority,
    status: t.status,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    assignment: (t.assignmentId && sources.get(t.assignmentId)) || null,
  };
}

/** Urutan standar: due_at asc, priority desc (high>medium>low), created_at asc. */
export const TASK_ORDER = [asc(tasks.dueAt), desc(tasks.priority), asc(tasks.createdAt)];

/** Batas bawah/atas filter tanggal: 'YYYY-MM-DD' memakai hari lokal user (to = inklusif). */
function boundary(value: string, tz: string, end: boolean): Date {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return startOfLocalDate(end ? addDays(value, 1) : value, tz);
  }
  return new Date(value);
}

export async function listTasks(
  userId: string,
  q: ListTasksQuery,
  tz: string,
  now = new Date(),
): Promise<Task[]> {
  const conds: SQL[] = [eq(tasks.userId, userId)];
  switch (q.status) {
    case 'todo':
    case 'doing':
    case 'done':
      conds.push(eq(tasks.status, q.status));
      break;
    case 'active':
      conds.push(inArray(tasks.status, ['todo', 'doing']));
      break;
    case 'overdue':
      conds.push(ne(tasks.status, 'done'), lt(tasks.dueAt, now));
      break;
    default:
      break;
  }
  if (q.q) {
    const pattern = `%${escapeLike(q.q)}%`;
    conds.push(or(ilike(tasks.title, pattern), ilike(tasks.course, pattern)) as SQL);
  }
  if (q.from) conds.push(gte(tasks.dueAt, boundary(q.from, tz, false)));
  if (q.to) {
    const isDate = /^\d{4}-\d{2}-\d{2}$/.test(q.to);
    conds.push(
      isDate ? lt(tasks.dueAt, boundary(q.to, tz, true)) : lte(tasks.dueAt, boundary(q.to, tz, true)),
    );
  }
  return getDb()
    .select()
    .from(tasks)
    .where(and(...conds))
    .orderBy(...TASK_ORDER)
    .limit(1000);
}

export async function getTask(userId: string, id: string): Promise<Task> {
  const [t] = await getDb()
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .limit(1);
  if (!t) throw notFound(TASK_NOT_FOUND);
  return t;
}

export async function createTask(userId: string, input: CreateTaskInput, now = new Date()): Promise<Task> {
  const [t] = await getDb()
    .insert(tasks)
    .values({ ...input, userId, completedAt: input.status === 'done' ? now : null })
    .returning();
  return t as Task;
}

/** completed_at diisi saat masuk ke done, null saat keluar dari done. */
function completedAtFor(
  prev: Task,
  nextStatus: Task['status'] | undefined,
  now: Date,
): Date | null | undefined {
  if (!nextStatus || nextStatus === prev.status) return undefined;
  return nextStatus === 'done' ? now : null;
}

export async function updateTask(
  userId: string,
  id: string,
  input: UpdateTaskInput,
  now = new Date(),
): Promise<Task> {
  const prev = await getTask(userId, id);
  const patch: Partial<Task> = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  // Tugas dari kelas: anggota hanya boleh mengubah status.
  if (prev.assignmentId && Object.keys(patch).some((k) => k !== 'status')) throw assignedReadonly();
  const completedAt = completedAtFor(prev, input.status, now);
  if (completedAt !== undefined) patch.completedAt = completedAt;
  if (!Object.keys(patch).length) return prev;
  const [t] = await getDb()
    .update(tasks)
    .set(patch)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning();
  if (!t) throw notFound(TASK_NOT_FOUND);
  return t;
}

const NEXT_STATUS: Record<Task['status'], Task['status']> = { todo: 'doing', doing: 'done', done: 'todo' };

export async function cycleStatus(userId: string, id: string, now = new Date()): Promise<Task> {
  const prev = await getTask(userId, id);
  return updateTask(userId, id, { status: NEXT_STATUS[prev.status] }, now);
}

export async function deleteTask(userId: string, id: string): Promise<void> {
  const prev = await getTask(userId, id);
  if (prev.assignmentId) throw assignedReadonly();
  const res = await getDb()
    .delete(tasks)
    .where(and(eq(tasks.id, id), eq(tasks.userId, userId)))
    .returning({ id: tasks.id });
  if (!res.length) throw notFound(TASK_NOT_FOUND);
}

export interface TaskSummary {
  total: number;
  todo: number;
  doing: number;
  done: number;
  overdue: number;
  nextDeadline: TaskDto | null;
  focus: Array<{ task: TaskDto; score: number; reasons: string[] }>;
  weekly: { completed: number; total: number };
}

export async function taskSummary(userId: string, now = new Date()): Promise<TaskSummary> {
  const db = getDb();
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const [counts] = await db
    .select({
      total: sql<number>`count(*)::int`,
      todo: sql<number>`count(*) filter (where ${tasks.status} = 'todo')::int`,
      doing: sql<number>`count(*) filter (where ${tasks.status} = 'doing')::int`,
      done: sql<number>`count(*) filter (where ${tasks.status} = 'done')::int`,
      overdue: sql<number>`count(*) filter (where ${tasks.status} <> 'done' and ${tasks.dueAt} < ${now})::int`,
      weeklyCompleted: sql<number>`count(*) filter (where ${tasks.status} = 'done' and ${tasks.completedAt} >= ${weekAgo})::int`,
      weeklyTotal: sql<number>`count(*) filter (where (${tasks.dueAt} >= ${weekAgo} and ${tasks.dueAt} <= ${now}) or (${tasks.status} = 'done' and ${tasks.completedAt} >= ${weekAgo}))::int`,
    })
    .from(tasks)
    .where(eq(tasks.userId, userId));

  const active = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.userId, userId), ne(tasks.status, 'done')))
    .orderBy(...TASK_ORDER)
    .limit(500);

  const upcoming = active.find((t) => t.dueAt.getTime() >= now.getTime()) ?? null;
  const sources = await assignmentSources(active);
  const c = counts ?? {
    total: 0,
    todo: 0,
    doing: 0,
    done: 0,
    overdue: 0,
    weeklyCompleted: 0,
    weeklyTotal: 0,
  };
  return {
    total: c.total,
    todo: c.todo,
    doing: c.doing,
    done: c.done,
    overdue: c.overdue,
    nextDeadline: upcoming ? toTaskDto(upcoming, sources) : null,
    focus: topFocus(active, now, 3).map((f) => ({
      task: toTaskDto(f.task, sources),
      score: f.score,
      reasons: f.reasons,
    })),
    weekly: { completed: c.weeklyCompleted, total: c.weeklyTotal },
  };
}
