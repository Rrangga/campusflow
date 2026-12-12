import { Router } from 'express';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { adminStats } from './service.js';

/**
 * Panel peneliti (peran `admin`): hanya formulir responden dan statistiknya.
 * SEMUA path /admin/* melewati requireAuth + requireAdmin lebih dulu, sehingga path yang tidak
 * dikenal pun → 403 untuk mahasiswa (bukan bocor 404).
 */
export function adminGuard(): Router {
  const router = Router();
  router.use('/admin', requireAuth, requireAdmin);
  return router;
}

export function adminRouter(): Router {
  const router = Router();
  router.get('/admin/stats', async (_req, res) => {
    res.json(await adminStats());
  });
  return router;
}
