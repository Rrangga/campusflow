import { Router } from 'express';
import { parseOrThrow } from '../../lib/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { informationQuery, listInformation } from './service.js';

export function informationRouter(): Router {
  const router = Router();
  router.get('/information', requireAuth, async (req, res) => {
    const { category } = parseOrThrow(informationQuery, req.query);
    res.json({ items: listInformation(category) });
  });
  return router;
}
