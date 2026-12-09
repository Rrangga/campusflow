import type { CookieOptions, Response } from 'express';
import { getEnv } from '../../config/env.js';
import { SESSION_COOKIE } from './session.js';

function baseOptions(): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: getEnv().COOKIE_SECURE, path: '/' };
}

export function setSessionCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE, token, {
    ...baseOptions(),
    maxAge: Math.max(0, expiresAt.getTime() - Date.now()),
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, baseOptions());
}
