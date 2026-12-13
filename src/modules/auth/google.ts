import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { Router, type CookieOptions, type Response } from 'express';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { googleLoginEnabled, type Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import {
  passwordResets,
  pushSubscriptions,
  sessions,
  userIdentities,
  users,
  userSelect,
  type User,
} from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import { setSessionCookie } from './cookies.js';
import { isUniqueViolation } from './service.js';
import { createSession } from './session.js';

export const OAUTH_COOKIE = 'cf_oauth';
const OAUTH_PATH = '/api/auth/google';
const OAUTH_TTL_MS = 10 * 60 * 1000;
const ONBOARDING_URL = '/#onboarding';

/** Bagian OAuth2Client yang dipakai; di test diganti stub sehingga tidak ada panggilan jaringan. */
export type GoogleClient = Pick<OAuth2Client, 'generateAuthUrl'> & {
  getToken(opts: { code: string; codeVerifier: string }): Promise<{ tokens: { id_token?: string | null } }>;
  verifyIdToken(opts: {
    idToken: string;
    audience: string;
  }): Promise<{ getPayload(): GoogleClaims | undefined }>;
};

export interface GoogleClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  nonce?: string;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
}

/** Alasan gagal yang boleh sampai ke URL; pesannya disusun frontend. */
export type GoogleFailure = 'google' | 'closed' | 'disabled';

export class GoogleLoginError extends Error {
  constructor(
    public readonly reason: GoogleFailure,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleLoginError';
  }
}

/** Hanya path internal. Skema, host, `//`, dan backslash ditolak (kembali ke `/`). */
export function safeNext(value: unknown): string {
  if (typeof value !== 'string' || value.length > 300) return '/';
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\p{Cc}]/u.test(value)) return '/';
  return value;
}

interface OAuthState {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  exp: number;
}

const sign = (payload: string, secret: string) =>
  createHmac('sha256', `cf_oauth:${secret}`).update(payload).digest('base64url');

function encodeState(data: OAuthState, secret: string): string {
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${payload}.${sign(payload, secret)}`;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function decodeState(cookie: unknown, secret: string): OAuthState | null {
  if (typeof cookie !== 'string') return null;
  const [payload, signature] = cookie.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload, secret))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString()) as OAuthState;
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

/** Tambahkan parameter ke query di dalam hash: `/#join/ABC` → `/#join/ABC?notice=x`. */
function withHashParam(url: string, param: string): string {
  const target = url.includes('#') ? url : `${url}#dashboard`;
  return `${target}${target.includes('?', target.indexOf('#')) ? '&' : '?'}${param}`;
}

export interface GoogleLoginResult {
  user: User;
  isNew: boolean;
  /** Password lama dinonaktifkan karena emailnya belum pernah terbukti milik pembuat akun. */
  passwordDisabled: boolean;
}

async function findOrCreate(env: Env, profile: GoogleProfile): Promise<GoogleLoginResult> {
  return getDb().transaction(async (tx) => {
    const now = new Date();
    const [linked] = await tx
      .select({ user: userSelect })
      .from(userIdentities)
      .innerJoin(users, eq(users.id, userIdentities.userId))
      .where(and(eq(userIdentities.provider, 'google'), eq(userIdentities.providerUserId, profile.sub)))
      .limit(1);
    if (linked) return { user: linked.user, isNew: false, passwordDisabled: false };

    const identity = { provider: 'google' as const, providerUserId: profile.sub, email: profile.email };
    const [existing] = await tx
      .select(userSelect)
      .from(users)
      .where(eq(users.email, profile.email))
      .limit(1)
      .for('update');
    if (existing) {
      // Pre-hijacking: akun ini bisa saja dibuat orang lain memakai email pemilik Google.
      // Semua akses yang dibuat sebelum email terbukti (password, sesi, tautan reset, perangkat
      // push, dan feed kalender) dicabut.
      const unproven = existing.emailVerifiedAt === null;
      const [user] = await tx
        .update(users)
        .set({
          emailVerifiedAt: existing.emailVerifiedAt ?? now,
          ...(unproven ? { passwordHash: null, icsToken: null } : {}),
        })
        .where(eq(users.id, existing.id))
        .returning();
      if (unproven) {
        await tx.delete(sessions).where(eq(sessions.userId, existing.id));
        await tx.delete(passwordResets).where(eq(passwordResets.userId, existing.id));
        await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, existing.id));
      }
      await tx.insert(userIdentities).values({ ...identity, userId: existing.id });
      return {
        user: user as User,
        isNew: false,
        passwordDisabled: unproven && existing.passwordHash !== null,
      };
    }

    if (!env.REGISTRATION_OPEN) throw new GoogleLoginError('closed', 'pendaftaran ditutup');
    const [user] = await tx
      .insert(users)
      .values({
        name: profile.name,
        email: profile.email,
        emailVerifiedAt: now,
        role: env.ADMIN_EMAILS.includes(profile.email) ? 'admin' : 'student',
        timezone: env.TZ_DEFAULT,
      })
      .returning();
    await tx.insert(userIdentities).values({ ...identity, userId: (user as User).id });
    return { user: user as User, isNew: true, passwordDisabled: false };
  });
}

/** Cari, tautkan, atau buat akun dari profil Google yang sudah terverifikasi. */
export async function loginWithGoogle(env: Env, profile: GoogleProfile): Promise<GoogleLoginResult> {
  let result: GoogleLoginResult;
  try {
    result = await findOrCreate(env, profile);
  } catch (err) {
    // Dua callback bersamaan untuk akun baru yang sama: yang kalah cukup membaca hasil pemenangnya.
    if (!isUniqueViolation(err)) throw err;
    result = await findOrCreate(env, profile);
  }
  if (!result.user.isActive) throw new GoogleLoginError('disabled', 'akun nonaktif');
  return result;
}

/** Buat sesi lalu arahkan: user baru ke onboarding, kecuali sedang menyelesaikan ajakan kelas. */
export async function finishGoogleLogin(
  res: Response,
  result: GoogleLoginResult,
  next: string,
  userAgent?: string,
): Promise<void> {
  const session = await createSession(result.user.id, userAgent);
  setSessionCookie(res, session.token, session.expiresAt);
  let target = next;
  if (!result.user.onboardedAt && !next.startsWith('/#join/')) target = ONBOARDING_URL;
  if (result.passwordDisabled) target = withHashParam(target, 'notice=password-disabled');
  res.redirect(302, target);
}

export const redirectGoogleFailure = (res: Response, reason: GoogleFailure = 'google') =>
  res.redirect(302, `/#masuk?error=${reason}`);

function profileFrom(claims: GoogleClaims | undefined, nonce: string): GoogleProfile {
  if (!claims?.sub || !claims.nonce || !safeEqual(claims.nonce, nonce))
    throw new GoogleLoginError('google', 'nonce tidak cocok');
  if (claims.email_verified !== true || !claims.email)
    throw new GoogleLoginError('google', 'email belum terverifikasi');
  const email = claims.email.trim().toLowerCase();
  const name = (claims.name?.trim() || email.split('@')[0] || 'Mahasiswa').slice(0, 100);
  return { sub: claims.sub, email, name };
}

/** Login Google: Authorization Code + PKCE lewat redirect penuh, tanpa script Google di frontend. */
export function googleRouter(env: Env, limits: RateLimiters, injected?: GoogleClient): Router {
  const router = Router();
  const redirectUri = `${env.APP_ORIGIN}${OAUTH_PATH}/callback`;
  const cookie: CookieOptions = {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    path: OAUTH_PATH,
  };
  let client = injected;
  const getClient = (): GoogleClient => {
    if (!googleLoginEnabled(env)) throw notFound('Login Google tidak aktif.');
    client ??= new OAuth2Client({
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      redirectUri,
    }) as GoogleClient;
    return client;
  };

  router.get('/auth/google/start', limits.google, (req, res) => {
    const next = safeNext(req.query.next);
    if (!googleLoginEnabled(env) && env.DEV_ENDPOINTS)
      return res.redirect(302, `/api/dev/google-stub?next=${encodeURIComponent(next)}`);
    const google = getClient();
    const random = () => randomBytes(32).toString('base64url');
    const data = { state: random(), nonce: random(), verifier: random(), next };
    const url = new URL(
      google.generateAuthUrl({
        redirect_uri: redirectUri,
        scope: 'openid email profile',
        state: data.state,
        prompt: 'select_account',
        code_challenge: createHash('sha256').update(data.verifier).digest('base64url'),
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    );
    // Tidak ada di tipe GenerateAuthUrlOpts, tetapi wajib untuk mengikat id token ke permintaan ini.
    url.searchParams.set('nonce', data.nonce);
    res.cookie(
      OAUTH_COOKIE,
      encodeState({ ...data, exp: Date.now() + OAUTH_TTL_MS }, env.GOOGLE_CLIENT_SECRET),
      { ...cookie, maxAge: OAUTH_TTL_MS },
    );
    res.redirect(302, url.toString());
  });

  router.get('/auth/google/callback', limits.google, async (req, res) => {
    const google = getClient();
    const saved = decodeState(req.cookies?.[OAUTH_COOKIE], env.GOOGLE_CLIENT_SECRET);
    res.clearCookie(OAUTH_COOKIE, cookie);
    try {
      const { state, code } = req.query;
      if (!saved || typeof state !== 'string' || !safeEqual(state, saved.state))
        throw new GoogleLoginError('google', 'state tidak cocok');
      if (typeof code !== 'string' || !code)
        throw new GoogleLoginError('google', 'dibatalkan atau tanpa kode');
      const { tokens } = await google.getToken({ code, codeVerifier: saved.verifier });
      if (!tokens.id_token) throw new GoogleLoginError('google', 'tanpa id token');
      const ticket = await google.verifyIdToken({
        idToken: tokens.id_token,
        audience: env.GOOGLE_CLIENT_ID,
      });
      const result = await loginWithGoogle(env, profileFrom(ticket.getPayload(), saved.nonce));
      req.log.info({ userId: result.user.id, isNew: result.isNew }, 'login Google berhasil');
      await finishGoogleLogin(res, result, saved.next, req.get('user-agent'));
    } catch (err) {
      const known = err instanceof GoogleLoginError;
      // Hanya pesannya: objek error dari library bisa memuat kode atau token.
      const name = err instanceof Error ? err.name : 'unknown';
      req.log.warn({ reason: known ? err.message : name }, 'login Google gagal');
      redirectGoogleFailure(res, known ? err.reason : 'google');
    }
  });

  return router;
}
