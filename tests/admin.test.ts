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
  ['get', '/api/admin/options'],
  ['get', '/api/admin/users'],
  ['patch', '/api/admin/users/00000000-0000-4000-8000-000000000000'],
  ['post', '/api/admin/assignments/preview'],
  ['get', '/api/admin/assignments'],
  ['post', '/api/admin/assignments'],
  ['get', '/api/admin/assignments/00000000-0000-4000-8000-000000000000'],
  ['delete', '/api/admin/assignments/00000000-0000-4000-8000-000000000000'],
  ['get', '/api/admin/assignments/00000000-0000-4000-8000-000000000000/export.csv'],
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
      message: 'Akun dinonaktifkan. Hubungi admin.',
    });
    // Password salah tetap 401 generik (tidak membocorkan status akun).
    const wrong = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: 'salah-salah-1' });
    expect(wrong.status).toBe(401);
  });
});

describe('ADM-02/07 manajemen pengguna oleh admin', () => {
  it('daftar user: cari, filter kelas/prodi/peran, paginasi 20, tanpa hash password', async () => {
    const admin = await createUser(app, { email: ADMIN_EMAIL, name: 'Admin Uji' });
    for (let i = 0; i < 22; i++) {
      await createUser(app, {
        name: `Mhs ${String(i).padStart(2, '0')}`,
        classGroup: i % 2 ? 'IF-5A' : 'IF-5B',
        studyProgram: i < 3 ? 'Teknik Informatika' : 'Sistem Informasi',
      });
    }
    const p1 = await admin.agent.get('/api/admin/users');
    expect(p1.status).toBe(200);
    expect(p1.body).toMatchObject({ total: 23, page: 1, pageSize: 20 });
    expect(p1.body.items).toHaveLength(20);
    expect(p1.body.items[0].role).toBe('admin');
    expect(JSON.stringify(p1.body)).not.toMatch(/passwordHash|argon2/);
    expect((await admin.agent.get('/api/admin/users?page=2')).body.items).toHaveLength(3);
    expect((await admin.agent.get('/api/admin/users?classGroup=if-5a')).body.total).toBe(11);
    expect((await admin.agent.get('/api/admin/users?studyProgram=teknik%20informatika')).body.total).toBe(3);
    expect((await admin.agent.get('/api/admin/users?role=admin')).body.total).toBe(1);
    expect((await admin.agent.get('/api/admin/users?q=Mhs%2007')).body.items[0].name).toBe('Mhs 07');

    const options = await admin.agent.get('/api/admin/options');
    expect(options.body).toEqual({
      classGroups: ['IF-5A', 'IF-5B'],
      studyPrograms: ['Sistem Informasi', 'Teknik Informatika'],
    });
  });

  it('jadikan/cabut admin, nonaktifkan → sesi target dihapus; aturan diri sendiri & admin terakhir', async () => {
    const admin = await createUser(app, { email: ADMIN_EMAIL });
    const target = await createUser(app);

    const self = await admin.agent.patch(`/api/admin/users/${admin.user.id}`).send({ role: 'student' });
    expect(self.status).toBe(409);
    expect(
      (await admin.agent.patch(`/api/admin/users/${admin.user.id}`).send({ isActive: false })).status,
    ).toBe(409);

    const promote = await admin.agent.patch(`/api/admin/users/${target.user.id}`).send({ role: 'admin' });
    expect(promote.status).toBe(200);
    expect(promote.body.user.role).toBe('admin');
    // Target (kini admin) menurunkan admin pertama → boleh karena masih ada 1 admin aktif.
    expect(
      (await target.agent.patch(`/api/admin/users/${admin.user.id}`).send({ role: 'student' })).status,
    ).toBe(200);
    // Admin pertama sekarang student → tidak bisa akses admin.
    expect((await admin.agent.get('/api/admin/stats')).status).toBe(403);

    // Target adalah admin terakhir: tidak bisa diturunkan/dinonaktifkan oleh siapa pun (termasuk dirinya).
    await getDb().update(users).set({ role: 'admin' }).where(eq(users.id, admin.user.id));
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, admin.user.id));
    const last = await target.agent.patch(`/api/admin/users/${target.user.id}`).send({ isActive: false });
    expect(last.status).toBe(409);

    const student = await createUser(app);
    const off = await target.agent.patch(`/api/admin/users/${student.user.id}`).send({ isActive: false });
    expect(off.status).toBe(200);
    expect(off.body.user.isActive).toBe(false);
    expect((await student.agent.get('/api/auth/me')).status).toBe(401);
    const on = await target.agent.patch(`/api/admin/users/${student.user.id}`).send({ isActive: true });
    expect(on.body.user.isActive).toBe(true);

    expect((await target.agent.patch('/api/admin/users/bukan-uuid').send({ role: 'admin' })).status).toBe(
      404,
    );
    expect(
      (await target.agent.patch(`/api/admin/users/${student.user.id}`).send({ role: 'raja' })).status,
    ).toBe(400);
  });

  it('stats: jumlah mahasiswa aktif, aktif 7 hari, penugasan, formulir aktif', async () => {
    const admin = await createUser(app, { email: ADMIN_EMAIL });
    await createUser(app);
    await createUser(app);
    const res = await admin.agent.get('/api/admin/stats');
    expect(res.body).toEqual({ students: 2, activeLast7d: 2, assignments: 0, activeSurvey: null });
  });
});
