import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { eq } from 'drizzle-orm';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { notifications } from '../../db/schema.js';
import { requireUuid } from '../../lib/ids.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import {
  listNotifications,
  listNotificationsQuery,
  markAllRead,
  markRead,
  NOTIFICATION_NOT_FOUND,
} from './service.js';
import {
  deleteSubscription,
  listSubscriptions,
  sendToUser,
  SUBSCRIPTION_NOT_FOUND,
  subscriptionSchema,
  toSubscriptionDto,
  unsubscribeEndpoint,
  unsubscribeSchema,
  upsertSubscription,
} from './push.js';

export function pushRouter(env: Env, limiters: RateLimiters): Router {
  const router = Router();

  router.get('/push/vapid-public-key', (_req, res) => {
    res.json({ key: env.VAPID_PUBLIC_KEY });
  });

  router.post('/push/subscriptions', requireAuth, async (req, res) => {
    const input = parseOrThrow(subscriptionSchema, req.body);
    const row = await upsertSubscription(currentUser(req).id, input, req.get('user-agent'));
    res.status(201).json({ subscription: toSubscriptionDto(row) });
  });

  router.get('/push/subscriptions', requireAuth, async (req, res) => {
    const rows = await listSubscriptions(currentUser(req).id);
    res.json({ subscriptions: rows.map(toSubscriptionDto) });
  });

  router.delete('/push/subscriptions/:id', requireAuth, async (req, res) => {
    await deleteSubscription(currentUser(req).id, requireUuid(req.params.id, SUBSCRIPTION_NOT_FOUND));
    res.status(204).end();
  });

  router.post('/push/unsubscribe', requireAuth, async (req, res) => {
    const { endpoint } = parseOrThrow(unsubscribeSchema, req.body);
    await unsubscribeEndpoint(currentUser(req).id, endpoint);
    res.status(204).end();
  });

  router.post('/push/test', requireAuth, limiters.pushTest, async (req, res) => {
    const user = currentUser(req);
    const [n] = await getDb()
      .insert(notifications)
      .values({
        userId: user.id,
        kind: 'test',
        dedupeKey: `test:${user.id}:${randomUUID()}`,
        title: 'Notifikasi uji CampusFlow',
        body: 'Pengingat deadline sudah aktif di perangkat ini. 🎉',
        url: '/#dashboard',
      })
      .returning();
    if (!n) throw new Error('gagal membuat notifikasi uji');
    const result = await sendToUser(user.id, {
      title: n.title,
      body: n.body ?? '',
      url: n.url ?? '/#dashboard',
      tag: 'test',
      notificationId: n.id,
    });
    await getDb().update(notifications).set({ pushSentCount: result.sent }).where(eq(notifications.id, n.id));
    res.json(result);
  });

  return router;
}

export function notificationsRouter(): Router {
  const router = Router();
  router.use('/notifications', requireAuth);

  router.get('/notifications', async (req, res) => {
    const q = parseOrThrow(listNotificationsQuery, req.query);
    res.json(await listNotifications(currentUser(req).id, q));
  });

  router.post('/notifications/read-all', async (req, res) => {
    await markAllRead(currentUser(req).id);
    res.status(204).end();
  });

  router.post('/notifications/:id/read', async (req, res) => {
    await markRead(currentUser(req).id, requireUuid(req.params.id, NOTIFICATION_NOT_FOUND));
    res.status(204).end();
  });

  return router;
}
