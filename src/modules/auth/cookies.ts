import type { CookieOptions, Response } from 'express';
import { getEnv, type Env } from '../../config/env.js';
import { SESSION_COOKIE } from './session.js';

/** Flag cookie mengikuti env milik instance app yang melayani request (app.locals.env). */
function baseOptions(res: Response): CookieOptions {
  const env = (res.app?.locals.env as Env | undefined) ?? getEnv();
  return { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE, path: '/' };
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE, token, {
    ...baseOptions(res),
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, baseOptions(res));
}
