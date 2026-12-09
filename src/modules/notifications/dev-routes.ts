import { Router } from 'express';
import { z } from 'zod';
import { parseOrThrow } from '../../lib/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { runDailyDigest, runReminderJob } from './scheduler.js';

const bodySchema = z.object({ digest: z.boolean().optional() }).optional();

/**
 * Endpoint khusus pengembangan; hanya dipasang jika DEV_ENDPOINTS=true (default false).
 * Menjalankan job pengingat sekali untuk semua user (opsional juga digest harian).
 */
export function devRouter(): Router {
  const router = Router();
  router.post('/dev/run-reminders', requireAuth, async (req, res) => {
    const body = parseOrThrow(bodySchema, req.body ?? undefined);
    const reminders = await runReminderJob(new Date(), req.log);
    const digest = body?.digest ? await runDailyDigest(new Date(), req.log) : undefined;
    res.json({ reminders, ...(digest ? { digest } : {}) });
  });
  return router;
}
