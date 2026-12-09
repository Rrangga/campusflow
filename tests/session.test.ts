import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../src/db/client.js';
import { sessions, users } from '../src/db/schema.js';
import { dummyVerify, hashPassword, verifyPassword } from '../src/modules/auth/password.js';
import {
  cleanupExpiredSessions,
  createSession,
  deleteUserSessions,
  hashToken,
  rotateSession,
  SESSION_TTL_MS,
  validateSession,
} from '../src/modules/auth/session.js';
import { createTestApp, resetDb } from './helpers.js';

async function makeUser(nim: string) {
  const [u] = await getDb()
    .insert(users)
    .values({
      name: 'Sesi Uji',
      nim,
      email: `${nim}@example.com`,
      passwordHash: await hashPassword('password-uji-1'),
    })
    .returning();
  return u!;
}

describe('password (argon2id)', () => {
  it('hash memakai argon2id dan bisa diverifikasi', async () => {
    const hash = await hashPassword('rahasia123');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'rahasia123')).toBe(true);
    expect(await verifyPassword(hash, 'salah')).toBe(false);
    expect(await verifyPassword('bukan-hash', 'x')).toBe(false);
    expect(await dummyVerify('apa saja')).toBe(false);
  });
});

describe('session service', () => {
  beforeAll(async () => {
    createTestApp();
    await resetDb();
  });

  it('token mentah tidak tersimpan di DB, hanya hash SHA-256', async () => {
    const u = await makeUser('100000001');
    const s = await createSession(u.id, 'vitest');
    const rows = await getDb().select().from(sessions).where(eq(sessions.userId, u.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(hashToken(s.token));
    expect(rows[0]!.id).not.toBe(s.token);
    expect(JSON.stringify(rows)).not.toContain(s.token);
    const valid = await validateSession(s.token);
    expect(valid?.user.id).toBe(u.id);
  });

  it('sesi kedaluwarsa ditolak dan dihapus', async () => {
    const u = await makeUser('100000002');
    const past = new Date(Date.now() - SESSION_TTL_MS - 1000);
    const s = await createSession(u.id, undefined, past);
    expect(await validateSession(s.token)).toBeNull();
    const rows = await getDb().select().from(sessions).where(eq(sessions.id, s.id));
    expect(rows).toHaveLength(0);
  });

  it('token tidak dikenal ditolak', async () => {
    expect(await validateSession('tidak-ada')).toBeNull();
    expect(await validateSession(undefined)).toBeNull();
  });

  it('sliding expiry: diperpanjang jika sisa < 15 hari', async () => {
    const u = await makeUser('100000003');
    const created = new Date(Date.now() - 20 * 24 * 3600 * 1000);
    const s = await createSession(u.id, undefined, created);
    const valid = await validateSession(s.token);
    expect(valid?.renewedExpiresAt).toBeInstanceOf(Date);
    expect(valid!.renewedExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
    const fresh = await createSession(u.id);
    expect((await validateSession(fresh.token))?.renewedExpiresAt).toBeUndefined();
  });

  it('rotate mengganti token; delete semua kecuali sesi aktif', async () => {
    const u = await makeUser('100000004');
    const a = await createSession(u.id);
    const b = await createSession(u.id);
    const rotated = await rotateSession(a.id, u.id);
    expect(await validateSession(a.token)).toBeNull();
    expect((await validateSession(rotated.token))?.user.id).toBe(u.id);
    await deleteUserSessions(u.id, rotated.id);
    expect(await validateSession(b.token)).toBeNull();
    expect(await validateSession(rotated.token)).not.toBeNull();
  });

  it('cleanup menghapus sesi kedaluwarsa', async () => {
    const u = await makeUser('100000005');
    await createSession(u.id, undefined, new Date(Date.now() - SESSION_TTL_MS - 5000));
    expect(await cleanupExpiredSessions()).toBeGreaterThanOrEqual(1);
  });
});
