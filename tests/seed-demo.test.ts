import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import { getDb } from '../src/db/client.js';
import { agendas, assignments, classSchedules, surveys, tasks, users } from '../src/db/schema.js';
import {
  DEMO_ADMIN_EMAIL,
  DEMO_ASSIGNMENT_TITLE,
  DEMO_EMAIL,
  DEMO_NIM,
  DEMO_SURVEY_TITLE,
  seedAdminDemo,
  seedDemo,
} from '../src/db/seed-demo.js';
import { createTestApp, createUser, ORIGIN, resetDb } from './helpers.js';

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
  it('idempoten: dua kali → tetap 1 akun, 8 tugas, 5 kelas, 2 agenda; data user lain utuh', async () => {
    const other = await createUser(app);
    await other.agent
      .post('/api/tasks')
      .send({ title: 'Punya orang', course: 'X', dueAt: new Date(Date.now() + 3_600_000).toISOString() });
    const first = await seedDemo(PASSWORD);
    const second = await seedDemo(PASSWORD);
    expect(second.userId).not.toBe(first.userId);
    expect((await getDb().select().from(users).where(eq(users.email, DEMO_EMAIL))).length).toBe(1);
    expect(await counts(second.userId)).toEqual({ tasks: 8, classes: 5, agendas: 2 });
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
    expect(
      (await agent.get('/api/schedule')).body.schedule.map((c: { dayOfWeek: number }) => c.dayOfWeek),
    ).toEqual([1, 2, 3, 4, 5]);
  });

  it('menolak bila NIM demo dipakai akun lain; password demo terlalu pendek ditolak', async () => {
    await createUser(app, { nim: DEMO_NIM });
    await expect(seedDemo(PASSWORD)).rejects.toThrow(/sudah dipakai akun lain/);
    await expect(seedDemo('pendek')).rejects.toThrow(/minimal 8/);
  });
});

describe('seedAdminDemo() (ADM-12)', () => {
  it('admin demo + penugasan contoh ke IF-5A + formulir contoh nonaktif; idempoten', async () => {
    const other = await createUser(app, { classGroup: 'IF-5B' });
    const classmate = await createUser(app, { classGroup: 'IF-5A' });
    const { userId } = await seedDemo(PASSWORD);
    const first = await seedAdminDemo(PASSWORD);
    expect(first.recipients).toBe(2);
    const second = await seedAdminDemo(PASSWORD);
    expect(second.surveyId).toBe(first.surveyId);
    expect(second.recipients).toBe(2);

    const db = getDb();
    const [admin] = await db.select().from(users).where(eq(users.email, DEMO_ADMIN_EMAIL));
    expect(admin).toMatchObject({ role: 'admin', isActive: true });
    expect(await db.select().from(assignments)).toHaveLength(1);
    const demoTasks = await db.select().from(tasks).where(eq(tasks.assignmentId, second.assignmentId));
    expect(demoTasks.map((t) => t.userId).sort()).toEqual([userId, classmate.user.id].sort());
    expect((await counts(other.user.id)).tasks).toBe(0);

    const [survey] = await db.select().from(surveys).where(eq(surveys.id, second.surveyId));
    expect(survey).toMatchObject({ title: DEMO_SURVEY_TITLE, isActive: false, delaySeconds: 60 });
    expect(survey!.questions.map((q) => q.type)).toEqual([
      'single',
      'scale',
      'multiple',
      'scale',
      'long_text',
    ]);

    const agent = request.agent(app).set('Origin', ORIGIN);
    const login = await agent
      .post('/api/auth/login')
      .send({ identifier: DEMO_ADMIN_EMAIL, password: PASSWORD });
    expect(login.body.user.role).toBe('admin');
    expect((await agent.get('/api/admin/stats')).status).toBe(200);
    const demo = request.agent(app).set('Origin', ORIGIN);
    await demo.post('/api/auth/login').send({ identifier: DEMO_EMAIL, password: PASSWORD });
    const t = (await demo.get('/api/tasks')).body.tasks.find((x: { assignment: unknown }) => x.assignment);
    expect(t).toMatchObject({ title: DEMO_ASSIGNMENT_TITLE, assignment: { createdByName: 'Admin Demo' } });
  });
});
