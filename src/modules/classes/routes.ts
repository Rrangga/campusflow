import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import { requireKosma, requireMember } from './access.js';
import {
  createClassSchema,
  deleteClassSchema,
  joinSchema,
  memberActionSchema,
  updateClassSchema,
} from './schemas.js';
import {
  approveMember,
  classDetail,
  createClass,
  deleteClass,
  joinClass,
  leaveClass,
  listClasses,
  listMembers,
  previewClass,
  regenerateCode,
  removeMember,
  transferKosma,
  updateClass,
} from './service.js';

export function classesRouter(env: Env, limits: RateLimiters): Router {
  const router = Router();

  // Publik: dibuka dari tautan ajakan sebelum login.
  router.get('/classes/preview/:code', limits.classPreview, async (req, res) => {
    res.json({ class: await previewClass(req.params.code, env) });
  });

  router.use('/classes', requireAuth);

  router.get('/classes', async (req, res) => {
    res.json({ classes: await listClasses(currentUser(req).id) });
  });

  router.post('/classes', async (req, res) => {
    const input = parseOrThrow(createClassSchema, req.body);
    const access = await createClass(currentUser(req), input, env);
    res.status(201).json({ class: await classDetail(access, env) });
  });

  router.post('/classes/join', limits.classJoinIp, limits.classJoinUser, async (req, res) => {
    const { code } = parseOrThrow(joinSchema, req.body);
    res.json(await joinClass(currentUser(req), code, env));
  });

  router.get('/classes/:id', async (req, res) => {
    const access = await requireMember(currentUser(req).id, req.params.id);
    res.json({ class: await classDetail(access, env) });
  });

  router.patch('/classes/:id', async (req, res) => {
    const access = await requireKosma(currentUser(req).id, req.params.id);
    const cls = await updateClass(access.cls, parseOrThrow(updateClassSchema, req.body));
    res.json({ class: await classDetail({ ...access, cls }, env) });
  });

  router.delete('/classes/:id', async (req, res) => {
    const { cls } = await requireKosma(currentUser(req).id, req.params.id);
    await deleteClass(cls, parseOrThrow(deleteClassSchema, req.body).confirmName);
    res.status(204).end();
  });

  router.post('/classes/:id/code/regenerate', async (req, res) => {
    const access = await requireKosma(currentUser(req).id, req.params.id);
    res.json({ class: await classDetail({ ...access, cls: await regenerateCode(access.cls) }, env) });
  });

  router.post('/classes/:id/leave', async (req, res) => {
    const user = currentUser(req);
    await leaveClass(await requireMember(user.id, req.params.id), user.id);
    res.status(204).end();
  });

  router.get('/classes/:id/members', async (req, res) => {
    res.json(await listMembers(await requireMember(currentUser(req).id, req.params.id)));
  });

  router.patch('/classes/:id/members/:userId', async (req, res) => {
    const user = currentUser(req);
    const access = await requireKosma(user.id, req.params.id);
    const { action } = parseOrThrow(memberActionSchema, req.body);
    if (action === 'approve') await approveMember(access, req.params.userId, env);
    else await transferKosma(access, user.id, req.params.userId, env);
    res.json(await listMembers(await requireMember(user.id, access.cls.id)));
  });

  router.delete('/classes/:id/members/:userId', async (req, res) => {
    await removeMember(await requireKosma(currentUser(req).id, req.params.id), req.params.userId);
    res.status(204).end();
  });

  return router;
}
