import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.js';
import { notifications, pushSubscriptions } from '../src/db/schema.js';
import { isAllowedPushEndpoint, sendToUser } from '../src/modules/notifications/push.js';
import { createTestApp, createUser, ORIGIN, resetDb, type Agent } from './helpers.js';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => ({ sendNotification }));

class PushError extends Error {
  constructor(public statusCode: number) {
    super(`push error ${statusCode}`);
  }
}

const app = createTestApp();
let n = 0;
const sub = (host = 'fcm.googleapis.com') => ({
  endpoint: `https://${host}/fcm/send/abc-${n++}`,
  expirationTime: null,
  keys: {
    p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM',
    auth: 'tBHItJI5svbpez7KI4CCXg',
  },
});

async function subscribe(agent: Agent, body = sub()) {
  const res = await agent.post('/api/push/subscriptions').set('User-Agent', 'Mozilla/5.0 Uji').send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return { ...res.body.subscription, endpoint: body.endpoint };
}

beforeAll(async () => {
  await resetDb();
});

beforeEach(() => {
  sendNotification.mockReset();
  sendNotification.mockResolvedValue({ statusCode: 201, body: '', headers: {} });
});

describe('isAllowedPushEndpoint', () => {
  it.each([
    ['https://fcm.googleapis.com/fcm/send/x', true],
    ['https://updates.push.services.mozilla.com/wpush/v2/x', true],
    ['https://web.push.apple.com/QG', true],
    ['https://db5p.notify.windows.com/w/?token=x', true],
    ['http://fcm.googleapis.com/fcm/send/x', false],
    ['https://fcm.googleapis.com:8443/x', false],
    ['https://evil.com/fcm.googleapis.com', false],
    ['https://fcm.googleapis.com.evil.com/x', false],
    ['https://localhost/x', false],
    ['bukan url', false],
  ])('%s → %s', (url, ok) => {
    expect(isAllowedPushEndpoint(url)).toBe(ok);
  });
});

describe('/api/push', () => {
  it('vapid-public-key publik', async () => {
    const res = await request(app).get('/api/push/vapid-public-key');
    expect(res.status).toBe(200);
    expect(res.body.key).toBe(process.env.VAPID_PUBLIC_KEY);
  });

  it('butuh login untuk subscribe/list/test', async () => {
    const anon = request(app);
    expect((await anon.post('/api/push/subscriptions').set('Origin', ORIGIN).send(sub())).status).toBe(401);
    expect((await anon.get('/api/push/subscriptions')).status).toBe(401);
    expect((await anon.post('/api/push/test').set('Origin', ORIGIN)).status).toBe(401);
  });

  it('subscribe: validasi body dan endpoint yang diizinkan', async () => {
    const { agent } = await createUser(app);
    const bad = await agent
      .post('/api/push/subscriptions')
      .send({ endpoint: 'https://evil.example/x', keys: {} });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.endpoint).toBe('Endpoint push tidak didukung');
    expect(bad.body.error.fields['keys.p256dh'] ?? bad.body.error.fields.keys).toBeTruthy();
    const noKeys = await agent.post('/api/push/subscriptions').send({ endpoint: sub().endpoint });
    expect(noKeys.status).toBe(400);
  });

  it('subscribe upsert per endpoint; endpoint milik user lain dipindahkan', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const body = sub();
    const first = await subscribe(a.agent, body);
    const again = await subscribe(a.agent, { ...body, keys: { ...body.keys, auth: 'bmV3LWF1dGgta2V5' } });
    expect(again.id).toBe(first.id);
    const list = await a.agent.get('/api/push/subscriptions');
    expect(list.body.subscriptions).toHaveLength(1);
    expect(list.body.subscriptions[0]).toMatchObject({
      id: first.id,
      userAgent: 'Mozilla/5.0 Uji',
      lastSuccessAt: null,
    });
    expect(list.body.subscriptions[0]).not.toHaveProperty('endpoint');

    const moved = await subscribe(b.agent, body);
    expect(moved.id).toBe(first.id);
    expect((await a.agent.get('/api/push/subscriptions')).body.subscriptions).toHaveLength(0);
    expect((await b.agent.get('/api/push/subscriptions')).body.subscriptions).toHaveLength(1);
  });

  it('hapus perangkat: milik user lain / bukan UUID → 404; unsubscribe idempoten', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const s1 = await subscribe(a.agent);
    const s2 = await subscribe(a.agent);
    expect((await b.agent.delete(`/api/push/subscriptions/${s1.id}`)).status).toBe(404);
    expect((await a.agent.delete('/api/push/subscriptions/123')).status).toBe(404);
    expect((await a.agent.delete(`/api/push/subscriptions/${s1.id}`)).status).toBe(204);
    // user lain tidak bisa menghapus endpoint milik a lewat unsubscribe
    expect((await b.agent.post('/api/push/unsubscribe').send({ endpoint: s2.endpoint })).status).toBe(204);
    expect((await a.agent.get('/api/push/subscriptions')).body.subscriptions).toHaveLength(1);
    expect((await a.agent.post('/api/push/unsubscribe').send({ endpoint: s2.endpoint })).status).toBe(204);
    expect((await a.agent.post('/api/push/unsubscribe').send({ endpoint: s2.endpoint })).status).toBe(204);
    expect((await a.agent.get('/api/push/subscriptions')).body.subscriptions).toHaveLength(0);
  });

  it('maksimal 10 perangkat per user (yang terlama dihapus)', async () => {
    const { agent } = await createUser(app);
    const first = await subscribe(agent);
    for (let i = 0; i < 10; i++) await subscribe(agent);
    const list = (await agent.get('/api/push/subscriptions')).body.subscriptions as Array<{ id: string }>;
    expect(list).toHaveLength(10);
    expect(list.map((s) => s.id)).not.toContain(first.id);
  });

  it('kirim uji: payload benar, notifikasi tercatat, { sent, failed }', async () => {
    const { agent, user } = await createUser(app);
    const none = await agent.post('/api/push/test');
    expect(none.body).toEqual({ sent: 0, failed: 0 });
    await subscribe(agent);
    await subscribe(agent);
    const res = await agent.post('/api/push/test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: 2, failed: 0 });
    expect(sendNotification).toHaveBeenCalledTimes(2);
    const [subArg, payload, opts] = sendNotification.mock.calls[0]!;
    expect(subArg).toMatchObject({
      endpoint: expect.stringContaining('fcm.googleapis.com'),
      keys: { auth: expect.any(String) },
    });
    const p = JSON.parse(payload);
    expect(p).toMatchObject({ title: 'Notifikasi uji CampusFlow', url: '/#dashboard', tag: 'test' });
    expect(Buffer.byteLength(payload)).toBeLessThan(2048);
    expect(opts).toMatchObject({
      TTL: 21600,
      urgency: 'normal',
      vapidDetails: { subject: process.env.VAPID_SUBJECT },
    });
    const rows = await getDb().select().from(notifications).where(eq(notifications.userId, user.id));
    const sent = rows.find((r) => r.id === p.notificationId);
    expect(sent).toMatchObject({ kind: 'test', pushSentCount: 2 });
    const subs = await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    expect(subs.every((s) => s.lastSuccessAt !== null && s.failureCount === 0)).toBe(true);
  });

  it('rate limit kirim uji 5/jam per user', async () => {
    const limited = createTestApp({}, { pushTestPerUser: 5, registerPerIp: 10_000, apiPerClient: 100_000 });
    const { agent } = await createUser(limited);
    for (let i = 0; i < 5; i++) expect((await agent.post('/api/push/test')).status).toBe(200);
    const res = await agent.post('/api/push/test');
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('sendToUser()', () => {
  it('404/410 → subscription dihapus; error lain → failure_count++ dan dihapus setelah 5x', async () => {
    const { agent, user } = await createUser(app);
    const gone = await subscribe(agent);
    const expired = await subscribe(agent);
    const flaky = await subscribe(agent);
    const good = await subscribe(agent);
    sendNotification.mockImplementation(async (s: { endpoint: string }) => {
      if (s.endpoint === gone.endpoint) throw new PushError(410);
      if (s.endpoint === expired.endpoint) throw new PushError(404);
      if (s.endpoint === flaky.endpoint) throw new PushError(500);
      return { statusCode: 201 };
    });
    const payload = { title: 't', body: 'b', url: '/#tasks', tag: 'x' };
    const r = await sendToUser(user.id, payload, { urgency: 'high' });
    expect(r).toEqual({ sent: 1, failed: 3 });
    expect(sendNotification.mock.calls[0]![2]).toMatchObject({ urgency: 'high' });
    let rows = await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    expect(rows.map((s) => s.id).sort()).toEqual([flaky.id, good.id].sort());
    expect(rows.find((s) => s.id === flaky.id)!.failureCount).toBe(1);

    for (let i = 0; i < 3; i++) await sendToUser(user.id, payload);
    rows = await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    expect(rows.find((s) => s.id === flaky.id)!.failureCount).toBe(4);
    await sendToUser(user.id, payload);
    rows = await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    expect(rows.map((s) => s.id)).toEqual([good.id]);
  });

  it('sukses setelah gagal mereset failure_count', async () => {
    const { agent, user } = await createUser(app);
    const s = await subscribe(agent);
    sendNotification.mockRejectedValueOnce(new PushError(503));
    await sendToUser(user.id, { title: 't', body: 'b', url: '/', tag: 'x' });
    await sendToUser(user.id, { title: 't', body: 'b', url: '/', tag: 'x' });
    const [row] = await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
    expect(row).toMatchObject({ failureCount: 0 });
    expect(row!.lastSuccessAt).not.toBeNull();
  });
});

describe('/api/notifications', () => {
  async function seed(userId: string, count: number, startMs = Date.UTC(2026, 11, 1)) {
    const rows = Array.from({ length: count }, (_, i) => ({
      userId,
      kind: 'reminder_24h' as const,
      dedupeKey: `seed:${userId}:${i}`,
      title: `Notif ${i}`,
      body: 'Isi',
      url: '/#tasks',
      createdAt: new Date(startMs + i * 60_000),
    }));
    return getDb().insert(notifications).values(rows).returning();
  }

  it('401 tanpa sesi', async () => {
    expect((await request(app).get('/api/notifications')).status).toBe(401);
    expect((await request(app).post('/api/notifications/read-all').set('Origin', ORIGIN)).status).toBe(401);
  });

  it('terbaru dulu, limit, before (paginasi), unread filter, unreadCount', async () => {
    const { agent, user } = await createUser(app);
    const other = await createUser(app);
    await seed(user.id, 25);
    await seed(other.user.id, 3);
    const page1 = await agent.get('/api/notifications');
    expect(page1.status).toBe(200);
    expect(page1.body.unreadCount).toBe(25);
    expect(page1.body.items).toHaveLength(20);
    expect(page1.body.items[0]).toMatchObject({
      title: 'Notif 24',
      readAt: null,
      kind: 'reminder_24h',
      url: '/#tasks',
    });
    expect(page1.body.items[0]).not.toHaveProperty('dedupeKey');
    const last = page1.body.items.at(-1);
    const page2 = await agent.get(`/api/notifications?before=${encodeURIComponent(last.createdAt)}`);
    expect(page2.body.items.map((i: { title: string }) => i.title)).toEqual([
      'Notif 4',
      'Notif 3',
      'Notif 2',
      'Notif 1',
      'Notif 0',
    ]);
    const one = await agent.get('/api/notifications?limit=1');
    expect(one.body.items).toHaveLength(1);
    expect(one.body.unreadCount).toBe(25);
    expect((await agent.get('/api/notifications?limit=0')).status).toBe(400);
    expect((await agent.get('/api/notifications?limit=51')).status).toBe(400);
    expect((await agent.get('/api/notifications?before=kemarin')).status).toBe(400);
    expect((await agent.get('/api/notifications?unread=ya')).status).toBe(400);
  });

  it('tandai dibaca (idempoten), milik user lain → 404, read-all', async () => {
    const { agent, user } = await createUser(app);
    const other = await createUser(app);
    const [a, b] = await seed(user.id, 3);
    const [x] = await seed(other.user.id, 1);
    expect((await agent.post(`/api/notifications/${a!.id}/read`)).status).toBe(204);
    expect((await agent.post(`/api/notifications/${a!.id}/read`)).status).toBe(204);
    expect((await agent.post(`/api/notifications/${x!.id}/read`)).status).toBe(404);
    expect((await agent.post('/api/notifications/bukan-uuid/read')).status).toBe(404);
    const unread = await agent.get('/api/notifications?unread=true');
    expect(unread.body.unreadCount).toBe(2);
    expect(unread.body.items.map((i: { id: string }) => i.id)).not.toContain(a!.id);
    expect(unread.body.items.map((i: { id: string }) => i.id)).toContain(b!.id);
    expect((await agent.post('/api/notifications/read-all')).status).toBe(204);
    const after = await agent.get('/api/notifications');
    expect(after.body.unreadCount).toBe(0);
    expect(after.body.items.every((i: { readAt: string | null }) => i.readAt !== null)).toBe(true);
    // read-all tidak menyentuh milik user lain
    expect((await other.agent.get('/api/notifications')).body.unreadCount).toBe(1);
  });
});
