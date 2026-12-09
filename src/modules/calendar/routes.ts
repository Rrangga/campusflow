import { Router, type RequestHandler } from 'express';
import type { Env } from '../../config/env.js';
import { notFound } from '../../lib/errors.js';
import { localDateString } from '../../lib/time.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { buildIcs, disableFeed, rotateFeedToken, userByFeedToken } from './ics.js';
import { calendarQuery, monthEvents } from './service.js';

const ICS_TYPE = 'text/calendar; charset=utf-8';

export function calendarRouter(env: Env): Router {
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

  router.get('/calendar/export.ics', async (req, res) => {
    const ics = await buildIcs(currentUser(req), env.APP_ORIGIN);
    res.setHeader('Content-Type', ICS_TYPE);
    res.setHeader('Content-Disposition', 'attachment; filename="campusflow.ics"');
    res.send(ics);
  });

  router.post('/calendar/feed-token', async (req, res) => {
    const token = await rotateFeedToken(currentUser(req).id);
    res.json({ url: `${env.APP_ORIGIN}/cal/${token}.ics` });
  });

  router.delete('/calendar/feed-token', async (req, res) => {
    await disableFeed(currentUser(req).id);
    res.status(204).end();
  });

  return router;
}

/** Feed .ics publik bertoken (di luar /api; lihat API.md). */
export function calendarFeedRouter(env: Env, limiter: RequestHandler): Router {
  const router = Router();
  router.get('/cal/:file', limiter, async (req, res) => {
    const file = typeof req.params.file === 'string' ? req.params.file : '';
    const m = /^(.+)\.ics$/.exec(file);
    const user = m?.[1] ? await userByFeedToken(m[1]) : null;
    if (!user) throw notFound('Feed kalender tidak ditemukan.');
    res.setHeader('Content-Type', ICS_TYPE);
    res.setHeader('Cache-Control', 'private, max-age=900');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.send(await buildIcs(user, env.APP_ORIGIN));
  });
  return router;
}
