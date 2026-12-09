import { sql } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client.js';
import { agentFor, createTestApp, createUser, resetDb } from './helpers.js';

const app = createTestApp();

beforeAll(async () => {
  await resetDb();
});

describe('PATCH /api/me', () => {
  it('memperbarui profil; string kosong → null', async () => {
    const { agent } = await createUser(app);
    const res = await agent.patch('/api/me').send({
      name: 'Siti Aminah',
      studyProgram: 'Sistem Informasi',
      faculty: 'Sains dan Teknologi',
      university: 'Universitas Contoh',
      semester: 3,
    });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: 'Siti Aminah', faculty: 'Sains dan Teknologi', semester: 3 });
    const cleared = await agent.patch('/api/me').send({ faculty: '', semester: null });
    expect(cleared.body.user).toMatchObject({ faculty: null, semester: null, name: 'Siti Aminah' });
    expect((await agent.get('/api/auth/me')).body.user.studyProgram).toBe('Sistem Informasi');
  });

  it('validasi: semester di luar 1–14 dan nama kosong → 400', async () => {
    const { agent } = await createUser(app);
    const res = await agent.patch('/api/me').send({ semester: 20, name: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields).toMatchObject({
      semester: 'Semester harus angka 1–14',
      name: 'Nama wajib diisi',
    });
  });

  it('NIM milik user lain → 409', async () => {
    const a = await createUser(app);
    const b = await createUser(app);
    const res = await b.agent.patch('/api/me').send({ nim: a.input.nim });
    expect(res.status).toBe(409);
  });

  it('settings notifikasi', async () => {
    const { agent } = await createUser(app);
    const res = await agent.patch('/api/me/settings').send({ notify3h: false, notifyDailyDigest: false });
    expect(res.status).toBe(200);
    expect(res.body.user.settings).toEqual({ notify24h: true, notify3h: false, notifyDailyDigest: false });
    expect((await agent.patch('/api/me/settings').send({ notify3h: 'ya' })).status).toBe(400);
  });
});

describe('POST /api/me/password', () => {
  it('ganti password → sesi lain invalid, sesi sekarang tetap, password baru dipakai login', async () => {
    const { agent: current, input } = await createUser(app);
    const other = agentFor(app);
    expect(
      (await other.post('/api/auth/login').send({ identifier: input.email, password: input.password }))
        .status,
    ).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(200);

    const res = await current
      .post('/api/me/password')
      .send({ currentPassword: input.password, newPassword: 'password-baru-456' });
    expect(res.status).toBe(204);
    expect((await current.get('/api/auth/me')).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);

    const oldLogin = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: input.password });
    expect(oldLogin.status).toBe(401);
    const newLogin = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.nim, password: 'password-baru-456' });
    expect(newLogin.status).toBe(200);
  });

  it('password lama salah → 400 di kolom currentPassword', async () => {
    const { agent } = await createUser(app);
    const res = await agent
      .post('/api/me/password')
      .send({ currentPassword: 'salah', newPassword: 'password-baru-456' });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.currentPassword).toBe('Password saat ini salah');
  });
});

describe('DELETE /api/me', () => {
  it('hapus akun → data user hilang (cascade), cookie dihapus, login gagal', async () => {
    const { agent, user, input } = await createUser(app);
    expect((await agent.delete('/api/me').send({ password: 'salah' })).status).toBe(400);
    const res = await agent.delete('/api/me').send({ password: input.password });
    expect(res.status).toBe(204);
    expect(String(res.headers['set-cookie'])).toMatch(/cf_session=;/);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    const { rows } = await getDb().execute<{ n: number }>(
      sql`select (select count(*) from users where id = ${user.id})::int + (select count(*) from sessions where user_id = ${user.id})::int as n`,
    );
    expect(rows[0]!.n).toBe(0);
    const login = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: input.password });
    expect(login.status).toBe(401);
  });

  it('tanpa login → 401', async () => {
    expect((await agentFor(app).patch('/api/me').send({ name: 'x' })).status).toBe(401);
  });
});
