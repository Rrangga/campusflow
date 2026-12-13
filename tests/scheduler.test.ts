import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.js';
import { notifications, pushSubscriptions, sessions, tasks } from '../src/db/schema.js';
import {
  notificationsOf,
  reminder24hTitle,
  runCleanup,
  runDailyDigest,
  runReminderJob,
} from '../src/modules/notifications/scheduler.js';
import { createTestApp, createUser, resetDb, type Agent } from './helpers.js';

const sendNotification = vi.hoisted(() => vi.fn());
vi.mock('web-push', () => ({ sendNotification }));

const app = createTestApp();
const HOUR = 3_600_000;
// Rabu 9 Des 2026 12:00 WIB
const NOW = new Date('2026-12-09T05:00:00Z');
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);

async function addTask(
  userId: string,
  title: string,
  dueAt: Date,
  extra: Partial<typeof tasks.$inferInsert> = {},
) {
  const [t] = await getDb()
    .insert(tasks)
    .values({ userId, title, course: 'Jaringan Komputer', dueAt, ...extra })
    .returning();
  return t!;
}

async function subscribe(agent: Agent) {
  const res = await agent.post('/api/push/subscriptions').send({
    endpoint: `https://fcm.googleapis.com/fcm/send/${Math.random().toString(36).slice(2)}`,
    keys: {
      p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u',
      auth: 'tBHItJI5svbpez7KI4CCXg',
    },
  });
  expect(res.status).toBe(201);
}

beforeEach(async () => {
  await resetDb();
  sendNotification.mockReset();
  sendNotification.mockResolvedValue({ statusCode: 201 });
});

describe('runReminderJob()', () => {
  it('due +20 jam → tepat 1 notifikasi 24h; dijalankan ulang tidak ganda', async () => {
    const { agent, user } = await createUser(app);
    await subscribe(agent);
    const t = await addTask(user.id, 'Laporan Praktikum Jaringan', at(20));
    const r1 = await runReminderJob(NOW);
    expect(r1).toEqual({ created: 1, pushed: 1 });
    const [n] = await notificationsOf(user.id);
    expect(n).toMatchObject({
      kind: 'reminder_24h',
      taskId: t.id,
      title: 'Deadline besok: Laporan Praktikum Jaringan',
      body: 'Jaringan Komputer · Kamis 10 Des, 08:00',
      url: `/#tasks?focus=${t.id}`,
      pushSentCount: 1,
    });
    expect(n!.dueAtSnapshot?.toISOString()).toBe(t.dueAt.toISOString());
    const payload = JSON.parse(sendNotification.mock.calls[0]![1]);
    expect(payload).toEqual({
      title: 'Deadline besok: Laporan Praktikum Jaringan',
      body: 'Jaringan Komputer · Kamis 10 Des, 08:00',
      url: `/#tasks?focus=${t.id}`,
      tag: `task-${t.id}`,
      notificationId: n!.id,
    });
    expect(sendNotification.mock.calls[0]![2]).toMatchObject({ urgency: 'normal', TTL: 21600 });

    expect(await runReminderJob(new Date(NOW.getTime() + 5 * 60_000))).toEqual({ created: 0, pushed: 0 });
    expect(await notificationsOf(user.id)).toHaveLength(1);
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it('deadline diubah → notifikasi baru; tugas selesai → tidak ada', async () => {
    const { user } = await createUser(app);
    const t = await addTask(user.id, 'Esai', at(20));
    await addTask(user.id, 'Sudah beres', at(10), { status: 'done', completedAt: NOW });
    await runReminderJob(NOW);
    expect(await notificationsOf(user.id)).toHaveLength(1);
    await getDb()
      .update(tasks)
      .set({ dueAt: at(22) })
      .where(eq(tasks.id, t.id));
    expect((await runReminderJob(NOW)).created).toBe(1);
    const list = await notificationsOf(user.id);
    expect(list.map((n) => n.kind)).toEqual(['reminder_24h', 'reminder_24h']);
    expect(new Set(list.map((n) => n.dedupeKey)).size).toBe(2);
  });

  it('due +2 jam → hanya 3h (urgency high); jendela 24h tidak dikirim belakangan', async () => {
    const { agent, user } = await createUser(app);
    await subscribe(agent);
    const t = await addTask(user.id, 'Kuis', at(2));
    await runReminderJob(NOW);
    const list = await notificationsOf(user.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'reminder_3h', title: '3 jam lagi: Kuis', taskId: t.id });
    expect(sendNotification.mock.calls[0]![2]).toMatchObject({ urgency: 'high' });
    // job berikutnya tetap tidak menambah 24h maupun 3h ganda
    await runReminderJob(at(1));
    expect(await notificationsOf(user.id)).toHaveLength(1);
  });

  it('alur lengkap: 24h lalu 3h untuk tugas yang sama; deadline lewat → berhenti', async () => {
    const { user } = await createUser(app);
    await addTask(user.id, 'UTS', at(23));
    await runReminderJob(NOW);
    await runReminderJob(at(19)); // 4 jam lagi → masih jendela 24h (sudah terkirim)
    await runReminderJob(at(20.5)); // 2,5 jam lagi → 3h
    await runReminderJob(at(23.5)); // sudah lewat → tidak ada
    expect((await notificationsOf(user.id)).map((n) => n.kind).sort()).toEqual([
      'reminder_24h',
      'reminder_3h',
    ]);
  });

  it('batas jendela: tepat 24 jam & tepat 3 jam', async () => {
    const { user } = await createUser(app);
    await addTask(user.id, 'Tepat 24', at(24));
    await addTask(user.id, 'Lebih 24', at(24.01));
    await addTask(user.id, 'Tepat 3', at(3));
    await runReminderJob(NOW);
    const byTitle = Object.fromEntries((await notificationsOf(user.id)).map((n) => [n.title, n.kind]));
    expect(byTitle).toEqual({
      'Deadline besok: Tepat 24': 'reminder_24h',
      '3 jam lagi: Tepat 3': 'reminder_3h',
    });
  });

  it('judul H-1 membedakan jatuh tempo hari ini vs besok (zona waktu user)', async () => {
    const { user } = await createUser(app);
    await addTask(user.id, 'Malam ini', at(11)); // 23:00 WIB, hari yang sama
    await addTask(user.id, 'Besok pagi', at(20)); // 08:00 WIB, esok hari
    await runReminderJob(NOW);
    const titles = (await notificationsOf(user.id)).map((n) => n.title).sort();
    expect(titles).toEqual(['Deadline besok: Besok pagi', 'Deadline hari ini: Malam ini']);
  });

  it('reminder24hTitle memakai tanggal lokal, bukan tanggal UTC', () => {
    // 20:00 WIB = 13:00 UTC; 23:30 WIB = 16:30 UTC; 00:30 WIB esok = 17:30 UTC (hari UTC sama)
    const now = new Date('2026-12-09T13:00:00Z');
    expect(reminder24hTitle('X', new Date('2026-12-09T16:30:00Z'), now, 'Asia/Jakarta')).toBe(
      'Deadline hari ini: X',
    );
    expect(reminder24hTitle('X', new Date('2026-12-09T17:30:00Z'), now, 'Asia/Jakarta')).toBe(
      'Deadline besok: X',
    );
    expect(reminder24hTitle('X', new Date('2026-12-09T17:30:00Z'), now, 'UTC')).toBe('Deadline hari ini: X');
  });

  it('toggle notify_3h=false / notify_24h=false dihormati per user', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    expect((await a.agent.patch('/api/me/settings').send({ notify3h: false })).status).toBe(200);
    expect((await b.agent.patch('/api/me/settings').send({ notify24h: false })).status).toBe(200);
    await addTask(a.user.id, 'A dekat', at(2));
    await addTask(a.user.id, 'A besok', at(20));
    await addTask(b.user.id, 'B dekat', at(2));
    await addTask(b.user.id, 'B besok', at(20));
    await runReminderJob(NOW);
    expect((await notificationsOf(a.user.id)).map((n) => n.title)).toEqual(['Deadline besok: A besok']);
    expect((await notificationsOf(b.user.id)).map((n) => n.title)).toEqual(['3 jam lagi: B dekat']);
  });

  it('tanpa perangkat: notifikasi in-app tetap dibuat (push_sent_count 0)', async () => {
    const { user } = await createUser(app);
    await addTask(user.id, 'Tanpa HP', at(5));
    expect(await runReminderJob(NOW)).toEqual({ created: 1, pushed: 0 });
    expect((await notificationsOf(user.id))[0]!.pushSentCount).toBe(0);
  });

  it('push 410 saat job → subscription dihapus, notifikasi tetap ada', async () => {
    const { agent, user } = await createUser(app);
    await subscribe(agent);
    sendNotification.mockRejectedValue(Object.assign(new Error('gone'), { statusCode: 410 }));
    await addTask(user.id, 'X', at(5));
    expect(await runReminderJob(NOW)).toEqual({ created: 1, pushed: 0 });
    expect(
      await getDb().select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id)),
    ).toHaveLength(0);
  });

  it('judul panjang dipotong ≤ 120 karakter', async () => {
    const { user } = await createUser(app);
    await addTask(user.id, 'x'.repeat(120), at(5));
    await runReminderJob(NOW);
    const [n] = await notificationsOf(user.id);
    expect(n!.title.length).toBeLessThanOrEqual(120);
    expect(n!.title.endsWith('…')).toBe(true);
  });
});

describe('runDailyDigest()', () => {
  // 07:00 WIB Rabu 9 Des
  const MORNING = new Date('2026-12-09T00:00:00Z');

  it('menghitung tugas hari ini & besok (hari WIB), sekali per hari', async () => {
    const { agent, user } = await createUser(app);
    await subscribe(agent);
    await addTask(user.id, 'Hari ini 1', new Date('2026-12-09T16:00:00Z')); // Rabu 23:00 WIB
    await addTask(user.id, 'Besok 1', new Date('2026-12-09T17:30:00Z')); // Kamis 00:30 WIB
    await addTask(user.id, 'Besok 2', new Date('2026-12-10T10:00:00Z'));
    await addTask(user.id, 'Lusa', new Date('2026-12-11T03:00:00Z'));
    await addTask(user.id, 'Selesai', new Date('2026-12-09T10:00:00Z'), { status: 'done' });
    expect(await runDailyDigest(MORNING)).toEqual({ created: 1, pushed: 1 });
    const [n] = await notificationsOf(user.id);
    expect(n).toMatchObject({
      kind: 'daily_digest',
      title: 'Hari ini: 1 tugas, besok: 2 tugas',
      body: 'Hari ini 1, Besok 1, Besok 2',
      url: '/#tasks',
      dedupeKey: `daily_digest:${user.id}:2026-12-09`,
    });
    expect(await runDailyDigest(new Date(MORNING.getTime() + 60_000))).toEqual({ created: 0, pushed: 0 });
  });

  it('user dengan digest nonaktif atau tanpa tugas relevan tidak mendapat digest', async () => {
    const off = await createUser(app);
    const empty = await createUser(app);
    await off.agent.patch('/api/me/settings').send({ notifyDailyDigest: false });
    await addTask(off.user.id, 'Hari ini', new Date('2026-12-09T10:00:00Z'));
    await addTask(empty.user.id, 'Minggu depan', new Date('2026-12-16T10:00:00Z'));
    expect(await runDailyDigest(MORNING)).toEqual({ created: 0, pushed: 0 });
  });
});

describe('runCleanup()', () => {
  it('menghapus sesi kedaluwarsa dan notifikasi > 90 hari', async () => {
    const { user } = await createUser(app);
    await getDb()
      .insert(sessions)
      .values({
        userId: user.id,
        id: 'a'.repeat(64),
        expiresAt: new Date(NOW.getTime() - HOUR),
      });
    await getDb()
      .insert(notifications)
      .values([
        {
          userId: user.id,
          kind: 'test',
          dedupeKey: 'old',
          title: 'Lama',
          createdAt: new Date(NOW.getTime() - 91 * 24 * HOUR),
        },
        {
          userId: user.id,
          kind: 'test',
          dedupeKey: 'new',
          title: 'Baru',
          createdAt: new Date(NOW.getTime() - 10 * 24 * HOUR),
        },
      ]);
    const r = await runCleanup(NOW);
    expect(r).toEqual({ sessions: 1, notifications: 1 });
    expect((await notificationsOf(user.id)).map((n) => n.title)).toEqual(['Baru']);
    // sesi aktif milik createUser tetap ada
    expect(await getDb().select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(1);
  });
});

describe('POST /api/dev/run-reminders', () => {
  it('tidak ada (404) bila DEV_ENDPOINTS=false', async () => {
    const prodApp = createTestApp({ DEV_ENDPOINTS: 'false' });
    const { agent } = await createUser(prodApp);
    expect((await agent.post('/api/dev/run-reminders')).status).toBe(404);
  });

  it('menjalankan job sekali bila DEV_ENDPOINTS=true (butuh login)', async () => {
    const devApp = createTestApp({ DEV_ENDPOINTS: 'true' });
    const { agent, user } = await createUser(devApp);
    await addTask(user.id, 'Dev', new Date(Date.now() + 2 * HOUR));
    const res = await agent.post('/api/dev/run-reminders');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminders: { created: 1, pushed: 0 } });
    const again = await agent.post('/api/dev/run-reminders').send({ digest: true });
    expect(again.body.reminders).toEqual({ created: 0, pushed: 0 });
    expect(again.body.digest).toBeDefined();
    const anon = await (
      await import('supertest')
    )
      .default(devApp)
      .post('/api/dev/run-reminders')
      .set('Origin', 'http://localhost:3000');
    expect(anon.status).toBe(401);
  });
});
