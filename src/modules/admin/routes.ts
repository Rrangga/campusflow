import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAdmin, requireAuth } from '../../middleware/auth.js';
import { createAdminResetLink } from '../auth/reset.js';
import {
  adminOptions,
  adminStats,
  listUsers,
  listUsersQuery,
  patchUser,
  patchUserSchema,
  toAdminUserDto,
  USER_NOT_FOUND,
} from './service.js';

/**
 * Router admin. SEMUA path /admin/* melewati requireAuth + requireAdmin lebih dulu,
 * sehingga path yang tidak dikenal pun → 403 untuk non-admin (bukan bocor 404).
 */
export function adminGuard(): Router {
  const router = Router();
  router.use('/admin', requireAuth, requireAdmin);
  return router;
}

export function adminRouter(env: Env): Router {
  const router = Router();

  router.get('/admin/stats', async (_req, res) => {
    res.json(await adminStats());
  });

  router.get('/admin/options', async (_req, res) => {
    res.json(await adminOptions());
  });

  router.get('/admin/users', async (req, res) => {
    res.json(await listUsers(parseOrThrow(listUsersQuery, req.query)));
  });

  router.patch('/admin/users/:id', async (req, res) => {
    const id = requireUuid(req.params.id, USER_NOT_FOUND);
    const input = parseOrThrow(patchUserSchema, req.body);
    const user = await patchUser(currentUser(req).id, id, input);
    res.json({ user: toAdminUserDto(user) });
  });

  // Tautan hanya dikembalikan sekali di sini; yang disimpan di DB cuma hash-nya.
  router.post('/admin/users/:id/reset-link', async (req, res) => {
    const id = requireUuid(req.params.id, USER_NOT_FOUND);
    const link = await createAdminResetLink(env.APP_ORIGIN, id);
    req.log.info({ actorId: currentUser(req).id, userId: id }, 'admin membuat tautan reset password');
    res.status(201).json({ url: link.url, expiresAt: link.expiresAt.toISOString() });
  });

  return router;
}
