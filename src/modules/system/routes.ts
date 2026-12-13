import { Router } from 'express';
import { googleLoginEnabled, isLocalDev, type Env } from '../../config/env.js';
import { getPool } from '../../db/client.js';
import { aiModes } from '../ai/config.js';

async function pingDb(timeoutMs = 2000): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    });
    await Promise.race([getPool().query('select 1'), timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** GET /healthz (di luar /api). */
export function healthRouter(env: Env): Router {
  const router = Router();
  router.get('/healthz', async (_req, res) => {
    const dbOk = await pingDb();
    res.setHeader('Cache-Control', 'no-store');
    res
      .status(dbOk ? 200 : 503)
      .json({ status: dbOk ? 'ok' : 'error', db: dbOk ? 'ok' : 'down', version: env.APP_VERSION });
  });
  return router;
}

/** GET /api/meta (publik). */
export function metaRouter(env: Env): Router {
  const router = Router();
  router.get('/meta', (_req, res) => {
    res.json({
      appName: 'CampusFlow',
      version: env.APP_VERSION,
      vapidPublicKey: env.VAPID_PUBLIC_KEY,
      registrationOpen: env.REGISTRATION_OPEN,
      emailEnabled: env.EMAIL_ENABLED,
      // Di dev tanpa kredensial, tombolnya mengarah ke /api/dev/google-stub.
      googleLogin: googleLoginEnabled(env) || isLocalDev(env),
      ai: aiModes(env),
    });
  });
  return router;
}
