import express, { Router, type Request, type Response } from 'express';
import type { Logger } from 'pino';
import { eq } from 'drizzle-orm';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { assignments, type User } from '../../db/schema.js';
import { AppError, notFound } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import { createProviders, type AiClient } from '../ai/providers/index.js';
import { requireCourse, requireCourseManager, type CourseAccess } from '../classes/access.js';
import { getTask, TASK_NOT_FOUND } from '../tasks/service.js';
import { deleteGuide, guideForAssignment, guideForTask, guideSchema, saveGuide } from './guide.js';
import { createGuideGenerator, sourceOf, type GuideSource } from './guide-ai.js';
import {
  addAttachment,
  assignmentOfPost,
  deleteAttachment,
  documentTexts,
  downloadAttachment,
  listForAssignment,
  listForTask,
  requireOwnTask,
  type AttachmentOwner,
} from './service.js';

const MB = 1024 * 1024;

/** Nama berkas dikirim di header `X-File-Name` (URI-encoded). */
function fileNameOf(req: Request): string {
  const raw = req.get('x-file-name') ?? '';
  try {
    return decodeURIComponent(raw).slice(0, 300);
  } catch {
    return raw.slice(0, 300);
  }
}

function bodyBuffer(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body))
    throw new AppError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Kirim isi berkas dengan Content-Type application/octet-stream.',
    );
  return req.body;
}

/** `filename*` (RFC 5987) agar nama berbahasa Indonesia aman; `filename` hanya cadangan ASCII. */
function contentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

export function attachmentsRouter(
  env: Env,
  limits: RateLimiters,
  logger: Logger,
  aiClient?: AiClient,
): Router {
  const router = Router();
  const generator = createGuideGenerator(env, createProviders(env, aiClient), logger);
  const raw = express.raw({ type: 'application/octet-stream', limit: env.ATTACH_MAX_MB * MB });
  const classBase = '/classes/:id/courses/:courseId/posts/:postId';

  router.use(['/tasks/:id/attachments', '/tasks/:id/guide', '/attachments', classBase], requireAuth);

  async function ownTask(req: Request, manage: boolean) {
    const task = await getTask(currentUser(req).id, requireUuid(req.params.id, TASK_NOT_FOUND));
    if (manage) requireOwnTask(task);
    return task;
  }

  async function postAccess(
    req: Request,
    manage: boolean,
  ): Promise<{ access: CourseAccess; assignmentId: string }> {
    const user = currentUser(req);
    const access = manage
      ? await requireCourseManager(user.id, req.params.id, req.params.courseId)
      : await requireCourse(user.id, req.params.id, req.params.courseId);
    return { access, assignmentId: await assignmentOfPost(access, req.params.postId) };
  }

  async function assignmentSource(assignmentId: string): Promise<GuideSource> {
    const [a] = await getDb().select().from(assignments).where(eq(assignments.id, assignmentId)).limit(1);
    if (!a) throw notFound('Penugasan tidak ditemukan.');
    return sourceOf(a, await documentTexts({ id: '', assignmentId }));
  }

  const generate = async (user: User, source: GuideSource, res: Response) => {
    res.json({ body: await generator.generate(user, source, logger) });
  };

  // --- Tugas mandiri / tugas milik user ---
  router.get('/tasks/:id/attachments', async (req, res) => {
    res.json({ attachments: await listForTask(await ownTask(req, false)) });
  });

  router.post('/tasks/:id/attachments', limits.attachUpload, raw, async (req, res) => {
    const task = await ownTask(req, true);
    const attachment = await addAttachment(
      { taskId: task.id },
      currentUser(req).id,
      fileNameOf(req),
      bodyBuffer(req),
      env,
    );
    res.status(201).json({ attachment });
  });

  router.get('/tasks/:id/guide', async (req, res) => {
    res.json({ guide: await guideForTask(await ownTask(req, false)) });
  });

  router.post('/tasks/:id/guide/generate', limits.guide, async (req, res) => {
    const task = await ownTask(req, true);
    await generate(currentUser(req), sourceOf(task, await documentTexts(task)), res);
  });

  router.put('/tasks/:id/guide', async (req, res) => {
    const task = await ownTask(req, true);
    const input = parseOrThrow(guideSchema, req.body);
    res.json({ guide: await saveGuide({ taskId: task.id }, currentUser(req).id, input) });
  });

  router.delete('/tasks/:id/guide', async (req, res) => {
    const task = await ownTask(req, true);
    await deleteGuide({ taskId: task.id });
    res.status(204).end();
  });

  // --- Penugasan kelas: dikelola PJ mata kuliah dan kosma, dibaca anggota ---
  router.get(`${classBase}/attachments`, async (req, res) => {
    const { access, assignmentId } = await postAccess(req, false);
    res.json({ attachments: await listForAssignment(assignmentId, access.canManage) });
  });

  router.post(`${classBase}/attachments`, limits.attachUpload, raw, async (req, res) => {
    const { assignmentId } = await postAccess(req, true);
    const owner: AttachmentOwner = { assignmentId };
    const attachment = await addAttachment(owner, currentUser(req).id, fileNameOf(req), bodyBuffer(req), env);
    res.status(201).json({ attachment });
  });

  router.get(`${classBase}/guide`, async (req, res) => {
    const { access, assignmentId } = await postAccess(req, false);
    res.json({ guide: await guideForAssignment(assignmentId, access.canManage) });
  });

  router.post(`${classBase}/guide/generate`, limits.guide, async (req, res) => {
    const { assignmentId } = await postAccess(req, true);
    await generate(currentUser(req), await assignmentSource(assignmentId), res);
  });

  router.put(`${classBase}/guide`, async (req, res) => {
    const { assignmentId } = await postAccess(req, true);
    const input = parseOrThrow(guideSchema, req.body);
    res.json({ guide: await saveGuide({ assignmentId }, currentUser(req).id, input) });
  });

  router.delete(`${classBase}/guide`, async (req, res) => {
    const { assignmentId } = await postAccess(req, true);
    await deleteGuide({ assignmentId });
    res.status(204).end();
  });

  // --- Unduh dan hapus (hak akses diperiksa per lampiran) ---
  router.get('/attachments/:id', async (req, res) => {
    const file = await downloadAttachment(currentUser(req).id, req.params.id);
    res.setHeader('Content-Type', file.mime.startsWith('text/') ? `${file.mime}; charset=utf-8` : file.mime);
    res.setHeader('Content-Disposition', contentDisposition(file.fileName));
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    res.setHeader('Content-Length', String(file.content.length));
    res.end(file.content);
  });

  router.delete('/attachments/:id', async (req, res) => {
    await deleteAttachment(currentUser(req).id, req.params.id);
    res.status(204).end();
  });

  return router;
}
