import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { agentFor, createTestApp, createUser, makeUserInput, ORIGIN, resetDb } from './helpers.js';

const app = createTestApp();

beforeAll(async () => {
  await resetDb();
});

describe('POST /api/auth/register', () => {
  it('sukses 201 + cookie httpOnly, tanpa password hash di respons', async () => {
    const input = makeUserInput({ studyProgram: 'Teknik Informatika', semester: 5 });
    const res = await agentFor(app).post('/api/auth/register').send(input);
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      name: input.name,
      nim: input.nim,
      email: input.email,
      studyProgram: 'Teknik Informatika',
      semester: 5,
      timezone: 'Asia/Jakarta',
      settings: { notify24h: true, notify3h: true, notifyDailyDigest: true },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/password|argon/i);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cf_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('email disimpan lowercase; duplikat beda huruf besar/kecil → 409', async () => {
    const input = makeUserInput({ email: 'Budi.Santoso@Example.COM' });
    const first = await agentFor(app).post('/api/auth/register').send(input);
    expect(first.status).toBe(201);
    expect(first.body.user.email).toBe('budi.santoso@example.com');
    const dup = await agentFor(app)
      .post('/api/auth/register')
      .send(makeUserInput({ email: 'BUDI.SANTOSO@example.com' }));
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'CONFLICT', message: 'Email atau NIM sudah terdaftar' });
  });

  it('NIM duplikat → 409', async () => {
    const a = makeUserInput();
    expect((await agentFor(app).post('/api/auth/register').send(a)).status).toBe(201);
    const res = await agentFor(app)
      .post('/api/auth/register')
      .send(makeUserInput({ nim: a.nim }));
    expect(res.status).toBe(409);
  });

  it('input kurang → 400 dengan fields per kolom (Bahasa Indonesia)', async () => {
    const res = await agentFor(app)
      .post('/api/auth/register')
      .send({ email: 'bukan-email', nim: '12ab', password: '123' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.fields).toMatchObject({
      name: 'Nama wajib diisi',
      nim: 'NIM harus berupa 6–20 digit angka',
      email: 'Format email tidak valid',
      password: 'Password minimal 8 karakter',
    });
  });

  it('body kosong → 400 (bukan 500)', async () => {
    const res = await agentFor(app).post('/api/auth/register').send({});
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.error.fields).sort()).toEqual(['email', 'name', 'nim', 'password']);
  });

  it('password sama dengan NIM/email ditolak', async () => {
    const input = makeUserInput();
    const res = await agentFor(app)
      .post('/api/auth/register')
      .send({ ...input, password: input.email.toUpperCase() });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.password).toMatch(/tidak boleh sama/);
    const res2 = await agentFor(app)
      .post('/api/auth/register')
      .send({ ...input, password: `${input.nim}` });
    expect(res2.status).toBe(400);
  });

  it('pendaftaran ditutup → 403 REGISTRATION_CLOSED', async () => {
    const closed = createTestApp({ REGISTRATION_OPEN: 'false' });
    const res = await agentFor(closed).post('/api/auth/register').send(makeUserInput());
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REGISTRATION_CLOSED');
  });
});

describe('login / logout / me', () => {
  it('login via email (huruf besar) dan via NIM', async () => {
    const { input } = await createUser(app);
    const byEmail = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email.toUpperCase(), password: input.password });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.user.email).toBe(input.email);
    expect(String(byEmail.headers['set-cookie'])).toMatch(/cf_session=/);

    const byNim = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.nim, password: input.password });
    expect(byNim.status).toBe(200);
    expect(byNim.body.user.nim).toBe(input.nim);
  });

  it('password salah dan user tidak ada → 401 pesan generik yang sama', async () => {
    const { input } = await createUser(app);
    const wrong = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: 'salah-total' });
    const missing = await agentFor(app)
      .post('/api/auth/login')
      .send({ identifier: 'tidak.ada@example.com', password: 'salah-total' });
    for (const res of [wrong, missing]) {
      expect(res.status).toBe(401);
      expect(res.body.error).toEqual({
        code: 'INVALID_CREDENTIALS',
        message: 'Email/NIM atau password salah',
      });
    }
  });

  it('me → user; setelah logout me → 401', async () => {
    const { agent, input } = await createUser(app);
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(input.email);
    const out = await agent.post('/api/auth/logout');
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/cf_session=;/);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('tanpa cookie → 401 UNAUTHENTICATED', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('originCheck & rate limit', () => {
  it('POST tanpa Origin → 403; Origin berbeda → 403; Referer sama → lolos', async () => {
    const input = makeUserInput();
    const none = await request(app).post('/api/auth/login').send({ identifier: input.email, password: 'x' });
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe('FORBIDDEN');
    const evil = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ identifier: input.email, password: 'x' });
    expect(evil.status).toBe(403);
    const ref = await request(app)
      .post('/api/auth/login')
      .set('Referer', `${ORIGIN}/#dashboard`)
      .send({ identifier: input.email, password: 'x' });
    expect(ref.status).toBe(401);
  });

  it('body non-JSON → 415', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', ORIGIN)
      .type('form')
      .send('identifier=a&password=b');
    expect(res.status).toBe(415);
  });

  it('login ke-6 untuk identifier sama dalam 15 menit → 429', async () => {
    const strict = createTestApp({}, {});
    const { input } = await createUser(app);
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await agentFor(strict)
        .post('/api/auth/login')
        .send({ identifier: input.email, password: 'salah' });
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
    const blocked = await agentFor(strict)
      .post('/api/auth/login')
      .send({ identifier: input.email, password: input.password });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('IP diambil dari CF-Connecting-IP: register ke-6 dari IP sama → 429, IP lain lolos', async () => {
    const strict = createTestApp({}, {});
    for (let i = 0; i < 5; i++) {
      const res = await agentFor(strict)
        .post('/api/auth/register')
        .set('CF-Connecting-IP', '203.0.113.7')
        .send(makeUserInput());
      expect(res.status).toBe(201);
    }
    const sixth = await agentFor(strict)
      .post('/api/auth/register')
      .set('CF-Connecting-IP', '203.0.113.7')
      .send(makeUserInput());
    expect(sixth.status).toBe(429);
    const other = await agentFor(strict)
      .post('/api/auth/register')
      .set('CF-Connecting-IP', '203.0.113.8')
      .send(makeUserInput());
    expect(other.status).toBe(201);
  });
});

describe('Mode produksi (COOKIE_SECURE=true)', () => {
  it('cookie sesi Secure + HttpOnly + SameSite=Lax; HSTS & upgrade-insecure-requests aktif', async () => {
    const prod = createTestApp({ COOKIE_SECURE: 'true', DEV_ENDPOINTS: 'false' });
    const res = await agentFor(prod).post('/api/auth/register').send(makeUserInput());
    expect(res.status).toBe(201);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cf_session=/);
    expect(cookie).toMatch(/; Secure/);
    expect(cookie).toMatch(/; HttpOnly/);
    expect(cookie).toMatch(/; SameSite=Lax/);
    const page = await request(prod).get('/').set('Accept', 'text/html');
    expect(page.headers['strict-transport-security']).toMatch(/max-age=\d+/);
    expect(page.headers['content-security-policy']).toContain('upgrade-insecure-requests');
    expect(page.headers['x-content-type-options']).toBe('nosniff');
    expect(page.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(page.headers['permissions-policy']).toContain('camera=()');
    expect(page.headers['x-powered-by']).toBeUndefined();
  });

  it('mode dev (COOKIE_SECURE=false): tanpa Secure dan tanpa HSTS', async () => {
    const res = await agentFor(app).post('/api/auth/register').send(makeUserInput());
    expect(String(res.headers['set-cookie'])).not.toMatch(/; Secure/);
    expect((await request(app).get('/')).headers['strict-transport-security']).toBeUndefined();
  });
});
