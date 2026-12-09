import { Router } from 'express';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { answer, assistantSchema } from './service.js';

export function assistantRouter(): Router {
  const router = Router();
  router.post('/assistant', requireAuth, async (req, res) => {
    const { message } = parseOrThrow(assistantSchema, req.body);
    res.json(await answer(currentUser(req), message));
  });
  return router;
}
