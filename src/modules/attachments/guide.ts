import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { taskGuides, type Task, type TaskGuide } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import type { AttachmentOwner } from './service.js';

export const GUIDE_MAX_CHARS = 10_000;
export const GUIDE_NOT_FOUND = 'Panduan tidak ditemukan.';

export const guideSchema = z.object({
  body: z
    .string({ error: 'Isi panduan wajib diisi' })
    .trim()
    .min(20, 'Panduan terlalu pendek')
    .max(GUIDE_MAX_CHARS, `Panduan maksimal ${GUIDE_MAX_CHARS} karakter`),
  status: z.enum(['draft', 'published'], { error: 'Status tidak dikenal' }).default('published'),
  /** true bila teks berasal dari AI (diisi klien dari hasil `generate`). */
  fromAi: z.boolean().default(false),
});
export type GuideInput = z.output<typeof guideSchema>;

export interface GuideView {
  body: string;
  status: TaskGuide['status'];
  aiGenerated: boolean;
  updatedAt: string;
}

const toView = (g: TaskGuide): GuideView => ({
  body: g.body,
  status: g.status,
  aiGenerated: g.aiGenerated,
  updatedAt: g.updatedAt.toISOString(),
});

const ownerWhere = (owner: AttachmentOwner) =>
  'taskId' in owner ? eq(taskGuides.taskId, owner.taskId) : eq(taskGuides.assignmentId, owner.assignmentId);

async function find(owner: AttachmentOwner): Promise<TaskGuide | null> {
  const [row] = await getDb().select().from(taskGuides).where(ownerWhere(owner)).limit(1);
  return row ?? null;
}

/** Panduan untuk satu tugas milik user. Tugas kelas hanya menampilkan panduan yang sudah diterbitkan. */
export async function guideForTask(task: Pick<Task, 'id' | 'assignmentId'>): Promise<GuideView | null> {
  const g = await find(task.assignmentId ? { assignmentId: task.assignmentId } : { taskId: task.id });
  return g && (g.status === 'published' || !task.assignmentId) ? toView(g) : null;
}

/** Untuk PJ dan kosma `canManage` melihat draf; anggota biasa hanya yang terbit. */
export async function guideForAssignment(
  assignmentId: string,
  canManage: boolean,
): Promise<GuideView | null> {
  const g = await find({ assignmentId });
  return g && (canManage || g.status === 'published') ? toView(g) : null;
}

/** Simpan (buat atau ganti). Tugas mandiri selalu langsung terbit. */
export async function saveGuide(
  owner: AttachmentOwner,
  userId: string,
  input: GuideInput,
): Promise<GuideView> {
  const status = 'taskId' in owner ? 'published' : input.status;
  const values = { body: input.body, status, aiGenerated: input.fromAi, updatedBy: userId };
  const [row] = await getDb()
    .insert(taskGuides)
    .values({
      ...('taskId' in owner ? { taskId: owner.taskId } : { assignmentId: owner.assignmentId }),
      ...values,
    })
    .onConflictDoUpdate({
      target: 'taskId' in owner ? taskGuides.taskId : taskGuides.assignmentId,
      set: { ...values, updatedAt: new Date() },
    })
    .returning();
  if (!row) throw new Error('gagal menyimpan panduan');
  return toView(row);
}

export async function deleteGuide(owner: AttachmentOwner): Promise<void> {
  const rows = await getDb().delete(taskGuides).where(ownerWhere(owner)).returning({ id: taskGuides.id });
  if (!rows.length) throw notFound(GUIDE_NOT_FOUND);
}

/** Teks panduan yang boleh dipakai AI saat user bertanya tentang tugasnya (terbit saja). */
export async function publishedGuideBody(task: Pick<Task, 'id' | 'assignmentId'>): Promise<string | null> {
  const owner: AttachmentOwner = task.assignmentId
    ? { assignmentId: task.assignmentId }
    : { taskId: task.id };
  const [row] = await getDb()
    .select({ body: taskGuides.body })
    .from(taskGuides)
    .where(and(ownerWhere(owner), eq(taskGuides.status, 'published')))
    .limit(1);
  return row?.body ?? null;
}
