import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.js';
import { agendas, classes, classSchedules, surveys, tasks, users } from '../src/db/schema.js';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_EMAIL,
  DEMO_NIM,
  DEMO_SURVEY_TITLE,
  seedAdminDemo,
  seedClassDemo,
  seedDemo,
} from '../src/db/seed-demo.js';
import { createClassWith, createTestApp, createUser, ORIGIN, resetDb } from './helpers.js';

const app = createTestApp();
const PASSWORD = 'demo-password-uji';

beforeEach(async () => {
  await resetDb();
});

async function counts(userId: string) {
  const db = getDb();
  return {
    tasks: (await db.select().from(tasks).where(eq(tasks.userId, userId))).length,
    classes: (await db.select().from(classSchedules).where(eq(classSchedules.userId, userId))).length,
    agendas: (await db.select().from(agendas).where(eq(agendas.userId, userId))).length,
  };
}

describe('seedDemo()', () => {
  it('idempoten: dua kali → tetap 1 akun, 8 tugas, 1 jadwal pribadi, 2 agenda; data user lain utuh', async () => {
    const other = await createUser(app);
    await other.agent
      .post('/api/tasks')
      .send({ title: 'Punya orang', course: 'X', dueAt: new Date(Date.now() + 3_600_000).toISOString() });
    const first = await seedDemo(PASSWORD);
    const second = await seedDemo(PASSWORD);
    expect(second.userId).not.toBe(first.userId);
    expect((await getDb().select().from(users).where(eq(users.email, DEMO_EMAIL))).length).toBe(1);
    expect(await counts(second.userId)).toEqual({ tasks: 8, classes: 1, agendas: 2 });
    expect((await counts(first.userId)).tasks).toBe(0);
    expect((await counts(other.user.id)).tasks).toBe(1);
  });

  it('akun demo bisa login (email & NIM) dan datanya bervariasi', async () => {
    await seedDemo(PASSWORD);
    const agent = request.agent(app).set('Origin', ORIGIN);
    expect(
      (await agent.post('/api/auth/login').send({ identifier: DEMO_NIM, password: PASSWORD })).status,
    ).toBe(200);
    expect(
      (await agent.post('/api/auth/login').send({ identifier: DEMO_EMAIL, password: PASSWORD })).status,
    ).toBe(200);
    const s = (await agent.get('/api/tasks/summary')).body;
    expect(s).toMatchObject({ total: 8, done: 2, overdue: 1 });
    expect(s.nextDeadline).not.toBeNull();
  });

  it('menolak bila NIM demo dipakai akun lain; password demo terlalu pendek ditolak', async () => {
    await createUser(app, { nim: DEMO_NIM });
    await expect(seedDemo(PASSWORD)).rejects.toThrow(/sudah dipakai akun lain/);
    await expect(seedDemo('pendek')).rejects.toThrow(/minimal 8/);
  });
});

describe('seedClassDemo()', () => {
  it('kelas IF-5A lengkap dan idempoten; kelas milik orang lain utuh', async () => {
    const other = await createClassWith(app, { name: 'Kelas Sungguhan' });
    for (let i = 0; i < 2; i++) {
      await seedDemo(PASSWORD);
      await seedClassDemo(PASSWORD);
    }
    expect((await other.kosma.agent.get('/api/classes')).body.classes).toHaveLength(1);
    expect(await getDb().$count(classes)).toBe(2);

    const agent = request.agent(app).set('Origin', ORIGIN);
    await agent.post('/api/auth/login').send({ identifier: DEMO_EMAIL, password: PASSWORD }).expect(200);
    const [cls] = (await agent.get('/api/classes')).body.classes;
    expect(cls).toMatchObject({ name: 'IF-5A', role: 'member', memberCount: 5 });
    const detail = (await agent.get(`/api/classes/${cls.id}`)).body.class;
    expect(detail.courses).toHaveLength(4);
    expect(
      (await agent.get('/api/schedule')).body.schedule.map((c: { dayOfWeek: number }) => c.dayOfWeek),
    ).toEqual([1, 2, 3, 4, 5]);

    const courses = detail.courses as Array<{ id: string; name: string; isPj: boolean }>;
    const basdat = courses.find((c) => c.name === 'Basis Data')!;
    expect(basdat.isPj).toBe(true);
    const attendance = async (id: string) =>
      (await agent.get(`/api/classes/${cls.id}/courses/${id}/attendance`)).body.reports;
    expect(await attendance(basdat.id)).toMatchObject([{ verified: false, confirmations: 1 }]);
    expect(await attendance(courses.find((c) => c.name === 'Jaringan Komputer')!.id)).toMatchObject([
      { verified: true },
    ]);
    const tasks = (await agent.get('/api/tasks')).body.tasks as Array<{ title: string; assignment: unknown }>;
    expect(tasks.filter((t) => t.assignment).map((t) => t.title)).toEqual(['Normalisasi tabel peminjaman']);
    expect((await agent.get('/api/classes/overview')).body.posts).toHaveLength(3);
  });
});

describe('seedAdminDemo()', () => {
  it('akun peneliti demo + formulir contoh nonaktif; idempoten', async () => {
    const first = await seedAdminDemo(PASSWORD);
    const second = await seedAdminDemo(PASSWORD);
    expect(second.surveyId).toBe(first.surveyId);
    const db = getDb();
    const admins = await db.select().from(users).where(eq(users.email, DEMO_ADMIN_EMAIL));
    expect(admins).toHaveLength(1);
    expect(admins[0]).toMatchObject({ role: 'admin', isActive: true });
    const [survey] = await db.select().from(surveys).where(eq(surveys.id, second.surveyId));
    expect(survey).toMatchObject({ title: DEMO_SURVEY_TITLE, isActive: false, delaySeconds: 60 });
    expect(survey!.questions.map((q) => q.type)).toEqual([
      'single',
      'scale',
      'multiple',
      'scale',
      'long_text',
    ]);
  });
});
