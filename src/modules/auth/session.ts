import { createHash, randomBytes } from 'node:crypto';
import { and, eq, lt, ne } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { sessions, users, userSelect, type Session, type User } from '../../db/schema.js';

export const SESSION_COOKIE = 'cf_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;
export const LAST_SEEN_INTERVAL_MS = 5 * 60 * 1000;

export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const generateToken = (): string => randomBytes(32).toString('base64url');

export interface CreatedSession {
  token: string;
  id: string;
  expiresAt: Date;
}

export async function createSession(
  userId: string,
  userAgent?: string,
  now = new Date(),
): Promise<CreatedSession> {
  const token = generateToken();
  const id = hashToken(token);
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  await getDb()
    .insert(sessions)
    .values({
      id,
      userId,
      expiresAt,
      userAgent: userAgent?.slice(0, 300) ?? null,
      createdAt: now,
      lastSeenAt: now,
    });
  return { token, id, expiresAt };
}

export interface ValidSession {
  session: Session;
  user: User;
  /** Diisi jika masa berlaku diperpanjang (cookie perlu diperbarui). */
  renewedExpiresAt?: Date;
}

/** Validasi token mentah. Sesi kedaluwarsa dihapus dan ditolak. Sliding expiry. */
export async function validateSession(
  token: string | undefined,
  now = new Date(),
): Promise<ValidSession | null> {
  if (!token || token.length > 200) return null;
  const db = getDb();
  const id = hashToken(token);
  const [row] = await db
    .select({ session: sessions, user: userSelect })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(eq(sessions.id, id))
    .limit(1);
  if (!row) return null;
  if (row.session.expiresAt.getTime() <= now.getTime() || !row.user.isActive) {
    await db.delete(sessions).where(eq(sessions.id, id));
    return null;
  }
  const patch: Partial<Pick<Session, 'expiresAt' | 'lastSeenAt'>> = {};
  let renewedExpiresAt: Date | undefined;
  if (row.session.expiresAt.getTime() - now.getTime() < SESSION_RENEW_THRESHOLD_MS) {
    renewedExpiresAt = new Date(now.getTime() + SESSION_TTL_MS);
    patch.expiresAt = renewedExpiresAt;
  }
  if (now.getTime() - row.session.lastSeenAt.getTime() >= LAST_SEEN_INTERVAL_MS) {
    patch.lastSeenAt = now;
  }
  if (Object.keys(patch).length) {
    await db.update(sessions).set(patch).where(eq(sessions.id, id));
    Object.assign(row.session, patch);
  }
  return { session: row.session, user: row.user, renewedExpiresAt };
}

/** Ganti token sesi (mis. setelah ganti password) — sesi lama dihapus. */
export async function rotateSession(
  oldSessionId: string,
  userId: string,
  userAgent?: string,
): Promise<CreatedSession> {
  await getDb().delete(sessions).where(eq(sessions.id, oldSessionId));
  return createSession(userId, userAgent);
}

export async function deleteSessionByToken(token: string | undefined): Promise<void> {
  if (!token) return;
  await getDb()
    .delete(sessions)
    .where(eq(sessions.id, hashToken(token)));
}

/** Hapus semua sesi user, kecuali (opsional) satu sesi yang sedang dipakai. */
export async function deleteUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
  const cond = exceptSessionId
    ? and(eq(sessions.userId, userId), ne(sessions.id, exceptSessionId))
    : eq(sessions.userId, userId);
  await getDb().delete(sessions).where(cond);
}

export async function cleanupExpiredSessions(now = new Date()): Promise<number> {
  const res = await getDb()
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ id: sessions.id });
  return res.length;
}
