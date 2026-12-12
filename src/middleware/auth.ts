import type { Request, RequestHandler } from 'express';
import type { User } from '../db/schema.js';
import { AppError, unauthenticated } from '../lib/errors.js';
import { setSessionCookie } from '../modules/auth/cookies.js';
import { SESSION_COOKIE, validateSession } from '../modules/auth/session.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
    sessionId?: string;
  }
}

/** Wajib login: isi req.user dari cookie sesi, atau 401. */
export const requireAuth: RequestHandler = async (req, res, next) => {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  const valid = await validateSession(token);
  if (!valid) throw unauthenticated();
  req.user = valid.user;
  req.sessionId = valid.session.id;
  if (valid.renewedExpiresAt && token) setSessionCookie(res, token, valid.renewedExpiresAt);
  next();
};

/** Ambil user yang sudah diautentikasi (setelah requireAuth). */
export function currentUser(req: Request): User {
  if (!req.user) throw unauthenticated();
  return req.user;
}

/** Wajib peneliti, role `admin` (dipasang setelah requireAuth). Dicek di server, bukan hanya disembunyikan di UI. */
export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (currentUser(req).role !== 'admin') {
    throw new AppError(403, 'FORBIDDEN', 'Halaman ini khusus peneliti.');
  }
  next();
};
