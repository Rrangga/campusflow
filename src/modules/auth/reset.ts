import { and, eq, gt, lt } from 'drizzle-orm';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { passwordResets, sessions, users } from '../../db/schema.js';
import { AppError, conflict, notFound, validationError } from '../../lib/errors.js';
import { sendMail } from '../../lib/mailer.js';
import { hashPassword } from './password.js';
import { IDENTITY_PASSWORD_MESSAGE, isIdentityPassword } from './schemas.js';
import { findUserByIdentifier } from './service.js';
import { generateToken, hashToken } from './session.js';

const HOUR_MS = 60 * 60 * 1000;
export const EMAIL_RESET_TTL_MS = HOUR_MS;
/** Lebih lama: admin menyampaikannya manual (mis. lewat chat). */
export const ADMIN_RESET_TTL_MS = 24 * HOUR_MS;
export const RESET_INVALID_MESSAGE = 'Tautan ini sudah dipakai atau kedaluwarsa. Minta tautan baru.';

export interface ResetLink {
  url: string;
  expiresAt: Date;
}

/** Token ditaruh di fragment (#) supaya tidak pernah terkirim ke server atau masuk log. */
async function createResetLink(origin: string, userId: string, ttlMs: number): Promise<ResetLink> {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + ttlMs);
  await getDb()
    .insert(passwordResets)
    .values({ id: hashToken(token), userId, expiresAt });
  return { url: `${origin}/#reset?token=${token}`, expiresAt };
}

/** Tautan dari admin/CLI. Tautan lama user itu dibatalkan. */
export async function createAdminResetLink(origin: string, userId: string): Promise<ResetLink> {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw notFound('Pengguna tidak ditemukan.');
  if (!user.isActive) throw conflict('Akun ini nonaktif. Aktifkan dulu sebelum membuat tautan reset.');
  await db.delete(passwordResets).where(eq(passwordResets.userId, userId));
  return createResetLink(origin, userId, ADMIN_RESET_TTL_MS);
}

/** Kirim tautan ke email terdaftar. Diam saja bila akun tidak ada atau nonaktif. */
export async function requestResetEmail(env: Env, identifier: string): Promise<void> {
  const user = await findUserByIdentifier(identifier);
  if (!user?.isActive) return;
  const { url } = await createResetLink(env.APP_ORIGIN, user.id, EMAIL_RESET_TTL_MS);
  await sendMail(env, {
    to: user.email,
    subject: 'Buat password baru CampusFlow',
    text: `Halo ${user.name},

Ada permintaan untuk mengganti password akun CampusFlow kamu. Buka tautan ini untuk membuat password baru:

${url}

Tautan berlaku 1 jam dan hanya bisa dipakai sekali. Kalau bukan kamu yang meminta, abaikan email ini; password kamu tidak berubah.
`,
  });
}

/** Pakai tautan: ganti password, keluarkan semua perangkat, hanguskan semua tautan user itu. */
export async function resetPassword(token: string, password: string): Promise<string> {
  return getDb().transaction(async (tx) => {
    // DELETE lebih dulu: dua permintaan bersamaan tidak bisa memakai token yang sama.
    // Bila password ditolak di bawah, transaksi dibatalkan dan tautan tetap bisa dipakai.
    const [used] = await tx
      .delete(passwordResets)
      .where(and(eq(passwordResets.id, hashToken(token)), gt(passwordResets.expiresAt, new Date())))
      .returning({ userId: passwordResets.userId });
    const [user] = used ? await tx.select().from(users).where(eq(users.id, used.userId)).limit(1) : [];
    if (!user?.isActive) throw new AppError(400, 'RESET_INVALID', RESET_INVALID_MESSAGE);
    if (isIdentityPassword(password, user)) throw validationError({ password: IDENTITY_PASSWORD_MESSAGE });
    await tx
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, user.id));
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await tx.delete(passwordResets).where(eq(passwordResets.userId, user.id));
    return user.id;
  });
}

export async function cleanupExpiredResets(now = new Date()): Promise<void> {
  await getDb().delete(passwordResets).where(lt(passwordResets.expiresAt, now));
}
