import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client.js';
import { sessions, users } from '../src/db/schema.js';
import { applyAdminEmails, setRoleByEmail } from '../src/modules/users/roles.js';
import { agentFor, createTestApp, createUser, resetDb } from './helpers.js';

const ADMIN_EMAIL = 'admin-uji@campusflow.test';
const app = createTestApp({ ADMIN_EMAILS: `${ADMIN_EMAIL}, Admin2@CampusFlow.test` });

const ADMIN_ENDPOINTS: Array<[string, string]> = [
  ['get', '/api/admin/stats'],
  ['get', '/api/admin/surveys'],
  ['post', '/api/admin/surveys'],
  ['post', '/api/admin/surveys/00000000-0000-4000-8000-000000000000/activate'],
  ['get', '/api/admin/surveys/00000000-0000-4000-8000-000000000000/summary'],
  ['get', '/api/admin/surveys/00000000-0000-4000-8000-000000000000/export.csv'],
  ['get', '/api/admin/apa-saja'],
];

beforeEach(async () => {
  await resetDb();
});

describe('ADM-02 otorisasi admin', () => {
  it('tanpa login → 401 di /api/admin/*', async () => {
    const res = await request(app).get('/api/admin/stats');
    expect(res.status).toBe(401);
  });

  it('mahasiswa → 403 FORBIDDEN di SEMUA /api/admin/* (termasuk path tak dikenal)', async () => {
    const { agent } = await createUser(app);
    for (const [method, path] of ADMIN_ENDPOINTS) {
      const res = await (agent as unknown as Record<string, (p: string) => request.Test>)[method]!(path).send(
        {},
      );
      expect(res.status, `${method.toUpperCase()} ${path}`).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('email di ADMIN_EMAILS (beda huruf besar) jadi admin saat daftar; lainnya student', async () => {
    const admin = await createUser(app, { email: 'ADMIN2@campusflow.test' });
    expect(admin.user).toMatchObject({ role: 'admin', email: 'admin2@campusflow.test' });
    const student = await createUser(app);
    expect(student.user).toMatchObject({ role: 'student', classGroup: null });
    expect((await admin.agent.get('/api/admin/stats')).status).toBe(200);
  });

  it('applyAdminEmails menaikkan user lama; CLI setRoleByEmail mengubah peran', async () => {
    const { user } = await createUser(app, { email: 'lama@campusflow.test' });
    expect(await applyAdminEmails(['lama@campusflow.test', 'tidak-ada@x.test'])).toEqual([
      'lama@campusflow.test',
    ]);
    expect(await applyAdminEmails(['lama@campusflow.test'])).toEqual([]);
    const [row] = await getDb().select().from(users).where(eq(users.id, user.id));
    expect(row?.role).toBe('admin');
    expect((await setRoleByEmail(' LAMA@campusflow.test ', 'student'))?.role).toBe('student');
    expect(await setRoleByEmail('tidak-ada@x.test', 'admin')).toBeUndefined();
  });
});

describe('ADM-02 kelas di registrasi & profil', () => {
  it('classGroup dirapikan uppercase; role & classGroup ada di respons', async () => {
    const { agent, user } = await createUser(app, { classGroup: '  if-5a ' });
    expect(user).toMatchObject({ classGroup: 'IF-5A', role: 'student' });
    const res = await agent.patch('/api/me').send({ classGroup: 'si  3b' });
    expect(res.status).toBe(200);
    expect(res.body.user.classGroup).toBe('SI 3B');
    expect((await agent.patch('/api/me').send({ classGroup: '' })).body.user.classGroup).toBeNull();
    const bad = await agent.patch('/api/me').send({ classGroup: '<b>x</b>' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.classGroup).toMatch(/Kelas hanya boleh/);
    expect((await agent.get('/api/auth/me')).body.user).toHaveProperty('role', 'student');
  });
});

describe('ADM-02 akun nonaktif', () => {
  it('login akun nonaktif → 403 ACCOUNT_DISABLED; sesi yang ada langsung tidak berlaku', async () => {
    const { agent, user, input } = await createUser(app);
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, user.id));
    expect((await agent.get('/api/tasks')).status).toBe(401);
    expect(await getDb().select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0);
    const login = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: input.password });
    expect(login.status).toBe(403);
    expect(login.body.error).toMatchObject({
      code: 'ACCOUNT_DISABLED',
      message: 'Akun dinonaktifkan. Hubungi pengelola CampusFlow.',
    });
    // Password salah tetap 401 generik (tidak membocorkan status akun).
    const wrong = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: 'salah-salah-1' });
    expect(wrong.status).toBe(401);
  });
});

describe('KLS-02 panel peneliti', () => {
  const ID = '00000000-0000-4000-8000-000000000000';
  it('endpoint pengguna, penugasan, dan tautan reset sudah tidak ada (404)', async () => {
    const { agent } = await createUser(app, { email: ADMIN_EMAIL });
    for (const path of ['options', 'users', 'users?q=a', 'assignments', `assignments/${ID}`])
      expect((await agent.get(`/api/admin/${path}`)).status, path).toBe(404);
    expect((await agent.patch(`/api/admin/users/${ID}`).send({ role: 'admin' })).status).toBe(404);
    expect((await agent.post(`/api/admin/users/${ID}/reset-link`)).status).toBe(404);
    expect((await agent.post('/api/admin/assignments').send({})).status).toBe(404);
  });

  it('stats hanya berisi angka formulir, tanpa data pengguna', async () => {
    const { agent } = await createUser(app, { email: ADMIN_EMAIL });
    await createUser(app);
    const res = await agent.get('/api/admin/stats');
    expect(res.body).toEqual({ surveys: 0, responses: 0, activeSurvey: null });
  });
});
