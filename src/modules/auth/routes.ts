import { Router } from 'express';
import type { Env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import { syncAssignmentsSafely } from '../assignments/service.js';
import { toPublicUser } from '../users/serialize.js';
import { clearSessionCookie, setSessionCookie } from './cookies.js';
import { loginSchema, registerSchema } from './schemas.js';
import { authenticate, registerUser } from './service.js';
import { createSession, deleteSessionByToken, SESSION_COOKIE } from './session.js';

export function authRouter(env: Env, limits: RateLimiters): Router {
  const router = Router();

  router.post('/auth/register', limits.register, async (req, res) => {
    if (!env.REGISTRATION_OPEN) {
      throw new AppError(403, 'REGISTRATION_CLOSED', 'Pendaftaran akun baru sedang ditutup.');
    }
    const input = parseOrThrow(registerSchema, req.body);
    const user = await registerUser(input, env.TZ_DEFAULT, env.ADMIN_EMAILS);
    // Mahasiswa yang mendaftar setelah penugasan dibuat ikut menerimanya.
    await syncAssignmentsSafely(user.id, req.log);
    const session = await createSession(user.id, req.get('user-agent'));
    setSessionCookie(res, session.token, session.expiresAt);
    res.status(201).json({ user: toPublicUser(user) });
  });

  router.post('/auth/login', limits.loginIp, limits.loginIdentifier, async (req, res) => {
    const input = parseOrThrow(loginSchema, req.body);
    const user = await authenticate(input);
    const session = await createSession(user.id, req.get('user-agent'));
    setSessionCookie(res, session.token, session.expiresAt);
    res.json({ user: toPublicUser(user) });
  });

  router.post('/auth/logout', async (req, res) => {
    await deleteSessionByToken(req.cookies?.[SESSION_COOKIE] as string | undefined);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: toPublicUser(currentUser(req)) });
  });

  return router;
}
