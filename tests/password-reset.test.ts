import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client.js';
import { passwordResets, users } from '../src/db/schema.js';
import { ADMIN_RESET_TTL_MS } from '../src/modules/auth/reset.js';
import { agentFor, createTestApp, createUser, ORIGIN, resetDb, type LoggedInUser } from './helpers.js';

const ADMIN_EMAIL = 'admin@kampus.ac.id';
const NEW_PASSWORD = 'password-baru-456';
const app = createTestApp({ ADMIN_EMAILS: ADMIN_EMAIL });
const tokenOf = (url: string) => url.split('token=')[1]!;

const login = (identifier: string, password: string) =>
  agentFor(app).post('/api/auth/login').send({ identifier, password });
const reset = (token: string, password = NEW_PASSWORD) =>
  agentFor(app).post('/api/auth/reset').send({ token, password });

let admin: LoggedInUser;
let student: LoggedInUser;
const makeLink = async () => {
  const res = await admin.agent.post(`/api/admin/users/${student.user.id}/reset-link`);
  expect(res.status).toBe(201);
  return res.body as { url: string; expiresAt: string };
};

beforeEach(async () => {
  await resetDb();
  admin = await createUser(app, { email: ADMIN_EMAIL });
  student = await createUser(app);
});

describe('Tautan reset dari admin', () => {
  it('mengganti password, mengeluarkan semua perangkat, dan hanya berlaku sekali', async () => {
    const { url, expiresAt } = await makeLink();
    expect(url).toMatch(new RegExp(`^${ORIGIN}/#reset\\?token=[\\w-]{43}$`));
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now() + ADMIN_RESET_TTL_MS - 60_000);

    expect((await reset(tokenOf(url))).status).toBe(204);
    expect((await student.agent.get('/api/auth/me')).status).toBe(401);
    expect((await login(student.user.nim, student.input.password)).status).toBe(401);
    expect((await login(student.user.nim, NEW_PASSWORD)).status).toBe(200);

    const again = await reset(tokenOf(url), 'percobaan-kedua-789');
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('RESET_INVALID');
    expect((await login(student.user.nim, NEW_PASSWORD)).status).toBe(200);
  });

  it('token mentah tidak disimpan; tautan baru membatalkan yang lama', async () => {
    const first = await makeLink();
    const second = await makeLink();
    const rows = await getDb().select().from(passwordResets);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).not.toBe(tokenOf(second.url));
    expect((await reset(tokenOf(first.url))).status).toBe(400);
    expect((await reset(tokenOf(second.url))).status).toBe(204);
  });

  it('dua permintaan bersamaan: hanya satu yang berhasil', async () => {
    const token = tokenOf((await makeLink()).url);
    const res = await Promise.all([reset(token, 'balapan-satu-1'), reset(token, 'balapan-dua-2')]);
    expect(res.map((r) => r.status).sort()).toEqual([204, 400]);
  });

  it('kedaluwarsa, token ngawur, dan akun nonaktif → 400 tanpa mengubah password', async () => {
    const token = tokenOf((await makeLink()).url);
    await getDb()
      .update(passwordResets)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await reset(token)).status).toBe(400);
    expect((await reset('ngawur')).status).toBe(400);
    const fresh = tokenOf((await makeLink()).url);
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, student.user.id));
    expect((await reset(fresh)).status).toBe(400);
    await getDb().update(users).set({ isActive: true }).where(eq(users.id, student.user.id));
    expect((await login(student.user.nim, student.input.password)).status).toBe(200);
  });

  it('password ditolak (terlalu pendek / sama dengan NIM) tidak menghanguskan tautan', async () => {
    const token = tokenOf((await makeLink()).url);
    expect((await reset(token, 'pendek')).body.error.fields.password).toMatch(/minimal 8/);
    expect((await reset(token, student.user.nim)).body.error.fields.password).toMatch(/NIM/);
    expect((await reset(token)).status).toBe(204);
  });

  it('hanya admin; user tidak dikenal → 404; akun nonaktif → 409', async () => {
    const path = `/api/admin/users/${admin.user.id}/reset-link`;
    expect((await student.agent.post(path)).status).toBe(403);
    expect((await agentFor(app).post(path)).status).toBe(401);
    expect((await admin.agent.post('/api/admin/users/bukan-uuid/reset-link')).status).toBe(404);
    expect(
      (await admin.agent.post('/api/admin/users/00000000-0000-4000-8000-000000000000/reset-link')).status,
    ).toBe(404);
    await getDb().update(users).set({ isActive: false }).where(eq(users.id, student.user.id));
    expect((await admin.agent.post(`/api/admin/users/${student.user.id}/reset-link`)).status).toBe(409);
  });
});

describe('POST /api/auth/forgot', () => {
  let smtp: Server | undefined;
  const mails: string[] = [];
  afterEach(() => {
    smtp?.close();
    smtp = undefined;
    mails.length = 0;
  });

  /** Server SMTP mini: cukup untuk menerima satu email dari nodemailer sungguhan. */
  async function startSmtp(): Promise<string> {
    smtp = createServer((s) => {
      let data: string | null = null;
      s.write('220 uji\r\n');
      s.on('data', (buf) => {
        if (data !== null) {
          data += buf.toString();
          if (!data.endsWith('\r\n.\r\n')) return;
          mails.push(data);
          data = null;
          return s.write('250 ok\r\n');
        }
        const cmd = buf.toString().slice(0, 4).toUpperCase();
        if (cmd === 'DATA') data = '';
        s.write(cmd === 'DATA' ? '354 kirim\r\n' : cmd === 'QUIT' ? '221 dadah\r\n' : '250 ok\r\n');
      });
      s.on('error', () => {});
    });
    await new Promise<void>((r) => smtp!.listen(0, '127.0.0.1', r));
    return String((smtp.address() as AddressInfo).port);
  }

  it('EMAIL_ENABLED=false → 403 dan /meta memberi tahu frontend', async () => {
    expect((await request(app).get('/api/meta')).body.emailEnabled).toBe(false);
    const res = await agentFor(app).post('/api/auth/forgot').send({ identifier: student.user.nim });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_DISABLED');
  });

  it('mengirim tautan yang bisa dipakai; respons sama untuk akun yang tidak ada', async () => {
    const mailApp = createTestApp({
      EMAIL_ENABLED: 'true',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: await startSmtp(),
      MAIL_FROM: 'CampusFlow <noreply@example.com>',
    });
    const ask = (identifier: string) => agentFor(mailApp).post('/api/auth/forgot').send({ identifier });
    const unknown = await ask('tidak-ada@example.com');
    const known = await ask(student.user.nim);
    expect([unknown.status, unknown.body]).toEqual([known.status, known.body]);
    expect(known.status).toBe(202);

    await expect.poll(() => mails.length, { timeout: 5000 }).toBe(1);
    const body = mails[0]!.replace(/=\r\n/g, '').replace(/=3D/g, '=');
    expect(body).toContain(`To: ${student.user.email}`);
    const token = /#reset\?token=([\w-]{43})/.exec(body)?.[1];
    expect(token).toBeTruthy();
    expect((await reset(token!)).status).toBe(204);
    expect((await login(student.user.email, NEW_PASSWORD)).status).toBe(200);
  });

  it('isian kosong → 400; lebih dari 3 permintaan per akun → 429', async () => {
    const limited = createTestApp({}, {});
    const ask = (identifier: string) => agentFor(limited).post('/api/auth/forgot').send({ identifier });
    expect((await ask('')).body.error.fields.identifier).toBeTruthy();
    for (let i = 0; i < 3; i++) expect((await ask('1234567')).status).toBe(403);
    expect((await ask('1234567')).status).toBe(429);
  });
});
