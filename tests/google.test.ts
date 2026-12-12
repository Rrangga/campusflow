import { eq } from 'drizzle-orm';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client.js';
import { passwordResets, sessions, userIdentities, users } from '../src/db/schema.js';
import {
  loginWithGoogle,
  safeNext,
  type GoogleClaims,
  type GoogleClient,
} from '../src/modules/auth/google.js';
import { createResetLink } from '../src/modules/auth/reset.js';
import { agentFor, createTestApp, createUser, ORIGIN, relaxedLimits, resetDb, testEnv } from './helpers.js';

const CREDS = { GOOGLE_CLIENT_ID: 'id-uji', GOOGLE_CLIENT_SECRET: 'secret-uji' };

/** Stub OAuth2Client: klaim id token ditentukan test, nonce diambil dari URL otorisasi. */
const stub = {
  claims: {} as Partial<GoogleClaims>,
  nonce: '',
  calls: [] as Array<Record<string, unknown>>,
};
const googleClient: GoogleClient = {
  generateAuthUrl(opts = {}) {
    const url = new URL('https://accounts.google.test/auth');
    for (const [k, v] of Object.entries(opts)) url.searchParams.set(k, String(v));
    return url.toString();
  },
  async getToken(opts) {
    stub.calls.push(opts);
    return { tokens: { id_token: 'id-token-palsu' } };
  },
  async verifyIdToken(opts) {
    stub.calls.push(opts);
    const payload: GoogleClaims = {
      sub: 'sub-1',
      email: 'Mhs@Kampus.ac.id',
      email_verified: true,
      name: 'Siti Aminah',
      nonce: stub.nonce,
      ...stub.claims,
    };
    return { getPayload: () => payload };
  },
};
const app = createTestApp(CREDS, relaxedLimits, { googleClient });

beforeEach(async () => {
  await resetDb();
  stub.claims = {};
  stub.calls = [];
});

async function start(agent = agentFor(app), next?: string) {
  const res = await agent.get(
    `/api/auth/google/start${next === undefined ? '' : `?next=${encodeURIComponent(next)}`}`,
  );
  expect(res.status).toBe(302);
  const url = new URL(res.headers.location!);
  stub.nonce = url.searchParams.get('nonce')!;
  return { agent, res, url, state: url.searchParams.get('state')! };
}

async function login(next?: string, agent = agentFor(app)) {
  const { state } = await start(agent, next);
  const res = await agent.get(`/api/auth/google/callback?code=kode&state=${state}`);
  return { agent, res };
}
const allUsers = () => getDb().select().from(users);

describe('safeNext()', () => {
  it('hanya menerima path internal', () => {
    expect(safeNext('/#join/ABCDEFGH')).toBe('/#join/ABCDEFGH');
    for (const bad of ['https://jahat.test', '//jahat.test', '/\\jahat.test', 'tugas', '/a\nb', undefined, 1])
      expect(safeNext(bad), String(bad)).toBe('/');
  });
});

describe('GET /api/auth/google/start', () => {
  it('redirect ke Google dengan PKCE, state, nonce; cookie httpOnly dan Lax', async () => {
    const { url, res } = await start();
    const q = url.searchParams;
    expect(q.get('scope')).toBe('openid email profile');
    expect(q.get('code_challenge_method')).toBe('S256');
    expect(q.get('prompt')).toBe('select_account');
    expect(q.get('redirect_uri')).toBe(`${ORIGIN}/api/auth/google/callback`);
    for (const k of ['state', 'nonce', 'code_challenge']) expect(q.get(k)!.length).toBeGreaterThan(40);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/cf_oauth=.*Path=\/api\/auth\/google;.*HttpOnly; SameSite=Lax/);
  });

  it('tanpa kredensial → 404, tanpa cookie', async () => {
    const res = await request(createTestApp()).get('/api/auth/google/start');
    expect(res.status).toBe(404);
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('dibatasi 20 per 10 menit per IP', async () => {
    const limited = createTestApp(CREDS, {}, { googleClient });
    for (let i = 0; i < 20; i++)
      expect((await request(limited).get('/api/auth/google/start')).status).toBe(302);
    expect((await request(limited).get('/api/auth/google/start')).status).toBe(429);
  });
});

describe('GET /api/auth/google/callback', () => {
  it('akun baru: email terverifikasi, tanpa password dan NIM, ke onboarding', async () => {
    const { agent, res } = await login();
    expect(res.headers.location).toBe('/#onboarding');
    expect(String(res.headers['set-cookie'])).toMatch(/cf_oauth=;/);
    const me = (await agent.get('/api/auth/me')).body.user;
    expect(me).toMatchObject({
      name: 'Siti Aminah',
      email: 'mhs@kampus.ac.id',
      nim: null,
      role: 'student',
      hasPassword: false,
      emailVerified: true,
      onboarded: false,
    });
    expect(stub.calls[0]).toMatchObject({ code: 'kode' });
    expect(String(stub.calls[0]!.codeVerifier).length).toBeGreaterThanOrEqual(43);
    expect(stub.calls[1]).toMatchObject({ audience: 'id-uji' });
    expect((await agent.get('/api/me/identities')).body.items).toEqual([
      { provider: 'google', email: 'mhs@kampus.ac.id' },
    ]);
  });

  it('login kedua memakai akun yang sama walau email Google berubah', async () => {
    const first = await login();
    await first.agent.post('/api/me/onboarding').send({ nim: '1234567' });
    stub.claims = { email: 'baru@kampus.ac.id' };
    const { agent, res } = await login();
    expect(res.headers.location).toBe('/');
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('mhs@kampus.ac.id');
    expect(await allUsers()).toHaveLength(1);
  });

  it('kode gabung pada next dipertahankan untuk user baru', async () => {
    const { res } = await login('/#join/ABCDEFGH');
    expect(res.headers.location).toBe('/#join/ABCDEFGH');
  });

  it('next berbahaya diabaikan', async () => {
    await (await login()).agent.post('/api/me/onboarding').send({});
    for (const next of ['https://jahat.test/', '//jahat.test', '/\\jahat.test'])
      expect((await login(next)).res.headers.location).toBe('/');
  });

  it('email belum terverifikasi ditolak', async () => {
    stub.claims = { email_verified: false };
    const { agent, res } = await login();
    expect(res.headers.location).toBe('/#masuk?error=google');
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    expect(await allUsers()).toHaveLength(0);
  });

  it('state atau nonce salah, cookie dipalsukan, dan dibatalkan → ditolak', async () => {
    const fail = '/#masuk?error=google';
    const a = await start();
    expect((await a.agent.get('/api/auth/google/callback?code=x&state=salah')).headers.location).toBe(fail);
    // Cookie sudah dihapus: state yang benar pun tidak bisa dipakai ulang.
    expect((await a.agent.get(`/api/auth/google/callback?code=x&state=${a.state}`)).headers.location).toBe(
      fail,
    );

    const b = await start();
    const raw = String(b.res.headers['set-cookie']).match(/cf_oauth=([^;]+)/)![1]!;
    const [payload, sig] = raw.split('.') as [string, string];
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = Buffer.from(JSON.stringify({ ...data, next: '/#lain' })).toString('base64url');
    const tampered = await request(app)
      .get(`/api/auth/google/callback?code=x&state=${b.state}`)
      .set('Cookie', `cf_oauth=${forged}.${sig}`);
    expect(tampered.headers.location).toBe(fail);

    const c = await start();
    expect(
      (await c.agent.get(`/api/auth/google/callback?error=access_denied&state=${c.state}`)).headers.location,
    ).toBe(fail);

    stub.claims = { nonce: 'nonce-lain' };
    expect((await login()).res.headers.location).toBe(fail);
    expect(await allUsers()).toHaveLength(0);
  });

  it('pre-hijacking: password, sesi, dan tautan reset akun yang belum terverifikasi dicabut', async () => {
    const attacker = await createUser(app, { email: 'mhs@kampus.ac.id' });
    await createResetLink(ORIGIN, attacker.user.id);
    const { agent, res } = await login();
    expect(res.headers.location).toBe('/#onboarding?notice=password-disabled');
    expect((await attacker.agent.get('/api/auth/me')).status).toBe(401);
    expect(
      (
        await agentFor(app)
          .post('/api/auth/login')
          .send({ identifier: attacker.input.email, password: attacker.input.password })
      ).status,
    ).toBe(401);
    expect(await getDb().select().from(passwordResets)).toHaveLength(0);
    expect((await agent.get('/api/auth/me')).body.user).toMatchObject({
      id: attacker.user.id,
      hasPassword: false,
      emailVerified: true,
    });
  });

  it('akun yang emailnya sudah terverifikasi ditautkan tanpa kehilangan password', async () => {
    const owner = await createUser(app, { email: 'mhs@kampus.ac.id' });
    await getDb()
      .update(users)
      .set({ emailVerifiedAt: new Date(), onboardedAt: new Date() })
      .where(eq(users.id, owner.user.id));
    expect((await login()).res.headers.location).toBe('/');
    expect((await owner.agent.get('/api/auth/me')).body.user.hasPassword).toBe(true);
    expect(await getDb().select().from(userIdentities)).toHaveLength(1);
  });

  it('akun nonaktif dan pendaftaran tertutup punya alasan sendiri', async () => {
    const closed = createTestApp({ ...CREDS, REGISTRATION_OPEN: 'false' }, relaxedLimits, { googleClient });
    expect((await login(undefined, agentFor(closed))).res.headers.location).toBe('/#masuk?error=closed');
    await login();
    await getDb().update(users).set({ isActive: false });
    await getDb().delete(sessions);
    expect((await login()).res.headers.location).toBe('/#masuk?error=disabled');
    expect(await getDb().select().from(sessions)).toHaveLength(0);
  });

  it('dua login bersamaan untuk akun baru yang sama → satu akun', async () => {
    const env = testEnv(CREDS);
    const profile = { sub: 'sub-balapan', email: 'balapan@kampus.ac.id', name: 'Balapan' };
    const results = await Promise.all([1, 2, 3].map(() => loginWithGoogle(env, profile)));
    expect(new Set(results.map((r) => r.user.id)).size).toBe(1);
    expect(await allUsers()).toHaveLength(1);
  });
});

describe('akun tanpa password', () => {
  it('tidak bisa login dengan password; bisa membuat password pertama', async () => {
    const { agent } = await login();
    const tryLogin = (password: string) =>
      agentFor(app).post('/api/auth/login').send({ identifier: 'mhs@kampus.ac.id', password });
    expect((await tryLogin('apa-saja-123')).status).toBe(401);
    expect((await agent.delete('/api/me/identities/google')).status).toBe(409);
    expect((await agent.post('/api/me/password').send({ newPassword: 'mhs@kampus.ac.id' })).status).toBe(400);
    expect((await agent.post('/api/me/password').send({ newPassword: 'password-baru-1' })).status).toBe(204);
    expect((await tryLogin('password-baru-1')).status).toBe(200);
    // Setelah punya password, aturan biasa berlaku dan Google boleh dilepas.
    expect((await agent.post('/api/me/password').send({ newPassword: 'password-baru-2' })).status).toBe(400);
    expect((await agent.delete('/api/me/identities/google')).status).toBe(204);
    expect((await agent.get('/api/me/identities')).body.items).toEqual([]);
  });

  it('hapus akun dikonfirmasi dengan email', async () => {
    const { agent } = await login();
    const bad = await agent.delete('/api/me').send({ confirmEmail: 'lain@kampus.ac.id' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.fields.confirmEmail).toBeTruthy();
    expect((await agent.delete('/api/me').send({ password: 'x' })).status).toBe(400);
    expect((await agent.delete('/api/me').send({ confirmEmail: ' MHS@kampus.ac.id ' })).status).toBe(204);
    expect(await allUsers()).toHaveLength(0);
    expect(await getDb().select().from(userIdentities)).toHaveLength(0);
  });
});

describe('POST /api/me/onboarding', () => {
  it('daftar tanpa NIM; onboarding mengisi profil sekali dan tidak menimpa dengan kosong', async () => {
    const { agent, user } = await createUser(app, { nim: undefined });
    expect(user.nim).toBeNull();
    const res = await agent
      .post('/api/me/onboarding')
      .send({ nim: '12345678', university: 'UIN', studyProgram: '' });
    expect(res.body.user).toMatchObject({ nim: '12345678', university: 'UIN', onboarded: true });
    const again = await agent.post('/api/me/onboarding').send({ university: '' });
    expect(again.body.user).toMatchObject({ nim: '12345678', university: 'UIN', onboarded: true });
  });

  it('NIM milik orang lain → 409 pada kolom nim', async () => {
    const a = await createUser(app);
    const b = await createUser(app, { nim: undefined });
    const res = await b.agent.post('/api/me/onboarding').send({ nim: a.input.nim });
    expect(res.status).toBe(409);
    expect(res.body.error.fields.nim).toBeTruthy();
  });
});

describe('stub Google khusus dev', () => {
  it('hanya aktif bila DEV_ENDPOINTS=true dan origin lokal', async () => {
    const dev = createTestApp({ DEV_ENDPOINTS: 'true' });
    expect((await request(dev).get('/api/meta')).body.googleLogin).toBe(true);
    const agent = agentFor(dev);
    const start = await agent.get('/api/auth/google/start?next=%2F%23join%2FABCDEFGH');
    expect(start.headers.location).toBe('/api/dev/google-stub?next=%2F%23join%2FABCDEFGH');
    expect((await agent.get(start.headers.location!)).headers.location).toBe('/#join/ABCDEFGH');
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('google-demo@example.com');
    const direct = await agentFor(dev).get('/api/dev/google-stub?email=baru@example.com');
    expect(direct.headers.location).toBe('/#onboarding');

    const prod = createTestApp();
    expect((await request(prod).get('/api/dev/google-stub')).status).toBe(404);
    const publicOrigin = createTestApp({ DEV_ENDPOINTS: 'true', APP_ORIGIN: 'https://kampus.example.com' });
    expect((await request(publicOrigin).get('/api/dev/google-stub')).status).toBe(404);
  });
});

describe('halaman /privasi dan /ketentuan', () => {
  it('HTML statis tanpa script inline, kontak di-escape, saling menaut', async () => {
    const legal = createTestApp({ SUPPORT_EMAIL: "o'neil@example.com" });
    for (const path of ['/privasi', '/ketentuan']) {
      const res = await request(legal).get(path);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).not.toMatch(/<script(?![^>]*src=)/);
      expect(res.text).not.toContain("o'neil");
      expect(res.text).toContain('href="/privasi"');
      expect(res.text).toContain('href="/ketentuan"');
    }
    expect((await request(createTestApp()).get('/privasi')).text).not.toContain('mailto:');
  });
});
