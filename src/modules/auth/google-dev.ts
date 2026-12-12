import { createHash } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { isLocalDev, type Env } from '../../config/env.js';
import { parseOrThrow } from '../../lib/validate.js';
import {
  finishGoogleLogin,
  GoogleLoginError,
  loginWithGoogle,
  redirectGoogleFailure,
  safeNext,
} from './google.js';
import { emailField } from './schemas.js';

const querySchema = z.object({
  email: emailField.default('google-demo@example.com'),
  name: z.string().trim().min(1).max(100).default('Mahasiswa Google'),
  next: z.unknown().optional().transform(safeNext),
});

/**
 * `GET /api/dev/google-stub?email=&name=&next=` meniru hasil callback Google tanpa kredensial.
 * Ini login tanpa bukti apa pun: hanya dipasang bila DEV_ENDPOINTS=true DAN origin-nya lokal.
 */
export function googleStubRouter(env: Env): Router {
  const router = Router();
  if (!isLocalDev(env)) return router;
  router.get('/dev/google-stub', async (req, res) => {
    const { email, name, next } = parseOrThrow(querySchema, req.query);
    const sub = `stub-${createHash('sha256').update(email).digest('hex').slice(0, 24)}`;
    try {
      const result = await loginWithGoogle(env, { sub, email, name });
      await finishGoogleLogin(res, result, next, req.get('user-agent'));
    } catch (err) {
      if (!(err instanceof GoogleLoginError)) throw err;
      redirectGoogleFailure(res, err.reason);
    }
  });
  return router;
}
