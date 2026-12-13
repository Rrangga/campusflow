import { and, asc, eq, sql } from 'drizzle-orm';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import {
  assignments,
  coursePosts,
  taskAttachments,
  tasks,
  type Task,
  type TaskAttachment,
} from '../../db/schema.js';
import { AppError, notFound, validationError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { requireCourseManager, requireMember, type CourseAccess } from '../classes/access.js';
import { analyzeFile, safeFileName, type ExtractStatus } from './extract.js';

export const ATTACHMENT_NOT_FOUND = 'Lampiran tidak ditemukan.';
export const ASSIGNMENT_NOT_FOUND = 'Penugasan tidak ditemukan.';
const MB = 1024 * 1024;

export type AttachmentOwner = { taskId: string } | { assignmentId: string };

export interface AttachmentView {
  id: string;
  fileName: string;
  mime: string;
  sizeBytes: number;
  extractStatus: ExtractStatus;
  /** Lampiran milik penugasan kelas (dibaca semua anggota) atau milik tugas sendiri. */
  source: 'class' | 'own';
  canDelete: boolean;
  createdAt: string;
}

type Limits = Pick<Env, 'ATTACH_MAX_MB' | 'ATTACH_MAX_PER_TASK' | 'ATTACH_MAX_MB_PER_USER'>;

/** Kolom tanpa isi berkas, supaya daftar tidak menarik `bytea` dari database. */
const META = {
  id: taskAttachments.id,
  assignmentId: taskAttachments.assignmentId,
  taskId: taskAttachments.taskId,
  fileName: taskAttachments.fileName,
  mime: taskAttachments.mime,
  sizeBytes: taskAttachments.sizeBytes,
  extractStatus: taskAttachments.extractStatus,
  createdAt: taskAttachments.createdAt,
};

type Meta = Pick<
  TaskAttachment,
  'id' | 'assignmentId' | 'taskId' | 'fileName' | 'mime' | 'sizeBytes' | 'extractStatus' | 'createdAt'
>;

const toView = (m: Meta, canDelete: boolean): AttachmentView => ({
  id: m.id,
  fileName: m.fileName,
  mime: m.mime,
  sizeBytes: m.sizeBytes,
  extractStatus: m.extractStatus,
  source: m.assignmentId ? 'class' : 'own',
  canDelete,
  createdAt: m.createdAt.toISOString(),
});

const ownerWhere = (owner: AttachmentOwner) =>
  'taskId' in owner
    ? eq(taskAttachments.taskId, owner.taskId)
    : eq(taskAttachments.assignmentId, owner.assignmentId);

/**
 * Lampiran yang terlihat dari satu tugas milik user: miliknya sendiri, ditambah lampiran penugasan
 * kelas bila tugas itu turunan penugasan. Anggota hanya membaca; mengelola lewat halaman mata kuliah.
 */
export async function listForTask(task: Task): Promise<AttachmentView[]> {
  const own = task.assignmentId === null;
  const rows = await getDb()
    .select(META)
    .from(taskAttachments)
    .where(ownerWhere(own ? { taskId: task.id } : { assignmentId: task.assignmentId as string }))
    .orderBy(asc(taskAttachments.createdAt), asc(taskAttachments.id));
  return rows.map((m) => toView(m, own));
}

export async function listForAssignment(assignmentId: string, canManage: boolean): Promise<AttachmentView[]> {
  const rows = await getDb()
    .select(META)
    .from(taskAttachments)
    .where(eq(taskAttachments.assignmentId, assignmentId))
    .orderBy(asc(taskAttachments.createdAt), asc(taskAttachments.id));
  return rows.map((m) => toView(m, canManage));
}

/** Penugasan dari posting `assignment` di mata kuliah ini. Posting info tidak punya lampiran. */
export async function assignmentOfPost(access: CourseAccess, rawPostId: unknown): Promise<string> {
  const postId = requireUuid(rawPostId, ASSIGNMENT_NOT_FOUND);
  const [row] = await getDb()
    .select({ assignmentId: coursePosts.assignmentId })
    .from(coursePosts)
    .where(and(eq(coursePosts.id, postId), eq(coursePosts.courseId, access.course.id)))
    .limit(1);
  if (!row?.assignmentId) throw notFound(ASSIGNMENT_NOT_FOUND);
  return row.assignmentId;
}

/** Tugas mandiri saja; tugas dari kelas dikelola PJ. */
export function requireOwnTask(task: Task): void {
  if (task.assignmentId)
    throw new AppError(
      403,
      'ASSIGNED_TASK_READONLY',
      'Lampiran dan panduan tugas kelas dikelola PJ di halaman mata kuliah.',
    );
}

export async function addAttachment(
  owner: AttachmentOwner,
  userId: string,
  rawName: string,
  content: Buffer,
  limits: Limits,
): Promise<AttachmentView> {
  if (!content.length) throw validationError({ file: 'Berkas kosong' }, 'Berkas kosong.');
  if (content.length > limits.ATTACH_MAX_MB * MB)
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Ukuran berkas maksimal ${limits.ATTACH_MAX_MB} MB.`);
  const analyzed = await analyzeFile(content);
  if (!analyzed)
    throw new AppError(
      415,
      'UNSUPPORTED_FILE',
      'Jenis berkas tidak didukung. Gunakan PDF, DOCX, atau teks (.txt).',
    );
  const fileName = safeFileName(rawName, analyzed.kind);
  const lockKey = `attach:${'taskId' in owner ? owner.taskId : owner.assignmentId}`;
  const row = await getDb().transaction(async (tx) => {
    // Unggahan bersamaan ke tugas yang sama berjalan bergantian, supaya batas jumlah tidak terlampaui.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
    const [perTask] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(taskAttachments)
      .where(ownerWhere(owner));
    if ((perTask?.n ?? 0) >= limits.ATTACH_MAX_PER_TASK)
      throw new AppError(
        409,
        'ATTACHMENT_LIMIT',
        `Maksimal ${limits.ATTACH_MAX_PER_TASK} lampiran per tugas.`,
      );
    const [perUser] = await tx
      .select({ bytes: sql<number>`coalesce(sum(${taskAttachments.sizeBytes}), 0)::bigint` })
      .from(taskAttachments)
      .where(eq(taskAttachments.uploadedBy, userId));
    if (Number(perUser?.bytes ?? 0) + content.length > limits.ATTACH_MAX_MB_PER_USER * MB)
      throw new AppError(
        409,
        'ATTACHMENT_QUOTA',
        `Total lampiran kamu melewati ${limits.ATTACH_MAX_MB_PER_USER} MB. Hapus yang lama dulu.`,
      );
    const [inserted] = await tx
      .insert(taskAttachments)
      .values({
        ...('taskId' in owner ? { taskId: owner.taskId } : { assignmentId: owner.assignmentId }),
        uploadedBy: userId,
        fileName,
        mime: analyzed.mime,
        sizeBytes: content.length,
        content,
        extractedText: analyzed.text,
        extractStatus: analyzed.status,
      })
      .returning(META);
    if (!inserted) throw new Error('gagal menyimpan lampiran');
    return inserted;
  });
  return toView(row, true);
}

async function getRow(rawId: unknown): Promise<Meta> {
  const id = requireUuid(rawId, ATTACHMENT_NOT_FOUND);
  const [row] = await getDb().select(META).from(taskAttachments).where(eq(taskAttachments.id, id)).limit(1);
  if (!row) throw notFound(ATTACHMENT_NOT_FOUND);
  return row;
}

async function ownTaskOwnedBy(userId: string, taskId: string): Promise<void> {
  const [t] = await getDb()
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, userId)))
    .limit(1);
  if (!t) throw notFound(ATTACHMENT_NOT_FOUND);
}

async function classOfAssignment(assignmentId: string): Promise<{ classId: string; courseId: string }> {
  const [a] = await getDb()
    .select({ classId: assignments.classId, courseId: assignments.courseId })
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  if (!a?.classId || !a.courseId) throw notFound(ATTACHMENT_NOT_FOUND);
  return { classId: a.classId, courseId: a.courseId };
}

/** Isi berkas untuk diunduh; bukan pemilik atau anggota kelas → 404. */
export async function downloadAttachment(
  userId: string,
  rawId: unknown,
): Promise<Pick<TaskAttachment, 'fileName' | 'mime' | 'content'>> {
  const meta = await getRow(rawId);
  if (meta.taskId) await ownTaskOwnedBy(userId, meta.taskId);
  else await requireMember(userId, (await classOfAssignment(meta.assignmentId as string)).classId);
  const [row] = await getDb()
    .select({
      fileName: taskAttachments.fileName,
      mime: taskAttachments.mime,
      content: taskAttachments.content,
    })
    .from(taskAttachments)
    .where(eq(taskAttachments.id, meta.id))
    .limit(1);
  if (!row) throw notFound(ATTACHMENT_NOT_FOUND);
  return row;
}

/** Pemilik tugas mandiri, atau PJ mata kuliah / kosma untuk lampiran penugasan kelas. */
export async function deleteAttachment(userId: string, rawId: unknown): Promise<void> {
  const meta = await getRow(rawId);
  if (meta.taskId) await ownTaskOwnedBy(userId, meta.taskId);
  else {
    const { classId, courseId } = await classOfAssignment(meta.assignmentId as string);
    await requireCourseManager(userId, classId, courseId);
  }
  await getDb().delete(taskAttachments).where(eq(taskAttachments.id, meta.id));
}

export interface DocumentText {
  fileName: string;
  text: string;
}

/** Teks dokumen yang terbaca untuk satu tugas milik user (miliknya sendiri atau lewat penugasan kelas). */
export async function documentTexts(task: Pick<Task, 'id' | 'assignmentId'>): Promise<DocumentText[]> {
  const owner: AttachmentOwner = task.assignmentId
    ? { assignmentId: task.assignmentId }
    : { taskId: task.id };
  const rows = await getDb()
    .select({ fileName: taskAttachments.fileName, text: taskAttachments.extractedText })
    .from(taskAttachments)
    .where(and(ownerWhere(owner), eq(taskAttachments.extractStatus, 'ok')))
    .orderBy(asc(taskAttachments.createdAt), asc(taskAttachments.id));
  return rows.flatMap((r) => (r.text ? [{ fileName: r.fileName, text: r.text }] : []));
}
