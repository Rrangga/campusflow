import { Router } from 'express';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { calendarQuery, monthEvents } from './service.js';

export function calendarRouter(): Router {
  const router = Router();
  router.use('/calendar', requireAuth);

  router.get('/calendar', async (req, res) => {
    const user = currentUser(req);
    const { month } = parseOrThrow(calendarQuery, req.query);
    res.json(
      await monthEvents(
        user.id,
        user.timezone,
        month ?? localDateString(new Date(), user.timezone).slice(0, 7),
      ),
    );
  });

  return router;
}
