import { createHash } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { SESSION_COOKIE } from '../modules/auth/session.js';

export interface RateLimitConfig {
  enabled: boolean;
  loginPerIp: number;
  loginPerIdentifier: number;
  registerPerIp: number;
  passwordResetPerIp: number;
  googlePerIp: number;
  classJoinPerUser: number;
  classJoinPerIp: number;
  classPreviewPerIp: number;
  apiPerClient: number;
  pushTestPerUser: number;
  aiChatPerUser: number;
  attachUploadPerUser: number;
  guidePerUser: number;
}

export const defaultRateLimits: RateLimitConfig = {
  enabled: true,
  loginPerIp: 10,
  loginPerIdentifier: 5,
  registerPerIp: 5,
  passwordResetPerIp: 10,
  googlePerIp: 20,
  classJoinPerUser: 10,
  classJoinPerIp: 30,
  classPreviewPerIp: 30,
  apiPerClient: 300,
  pushTestPerUser: 5,
  aiChatPerUser: 6,
  attachUploadPerUser: 20,
  guidePerUser: 5,
};

/** IP klien: header CF-Connecting-IP dari Cloudflare Tunnel, fallback req.ip. */
export function clientIp(req: Request): string {
  const cf = req.get('cf-connecting-ip')?.trim();
  return cf || req.ip || 'unknown';
}

const ipKey = (req: Request) => ipKeyGenerator(clientIp(req));

const handler: Options['handler'] = (_req, res) => {
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan. Coba lagi beberapa saat lagi.' },
  });
};

function limiter(enabled: boolean, opts: Partial<Options>): RequestHandler {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler,
    validate: { trustProxy: false, xForwardedForHeader: false },
    ...opts,
  });
}

const MIN = 60 * 1000;

export function createRateLimiters(cfg: RateLimitConfig) {
  return {
    loginIp: limiter(cfg.enabled, {
      windowMs: 15 * MIN,
      limit: cfg.loginPerIp,
      keyGenerator: (req) => `login-ip:${ipKey(req)}`,
      skipSuccessfulRequests: true,
    }),
    loginIdentifier: limiter(cfg.enabled, {
      windowMs: 15 * MIN,
      limit: cfg.loginPerIdentifier,
      keyGenerator: (req) => {
        const id = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
        return `login-id:${id || ipKey(req)}`;
      },
      skipSuccessfulRequests: true,
    }),
    register: limiter(cfg.enabled, {
      windowMs: 60 * MIN,
      limit: cfg.registerPerIp,
      keyGenerator: (req) => `register:${ipKey(req)}`,
    }),
    /** Minta tautan reset & memakai tautan reset (berbagi kuota per IP). */
    passwordReset: limiter(cfg.enabled, {
      windowMs: 60 * MIN,
      limit: cfg.passwordResetPerIp,
      keyGenerator: (req) => `password-reset:${ipKey(req)}`,
    }),
    /** Maks. 3 email reset per jam untuk satu akun yang diminta, dari IP mana pun. */
    forgotIdentifier: limiter(cfg.enabled, {
      windowMs: 60 * MIN,
      limit: 3,
      keyGenerator: (req) => {
        const id = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
        return `forgot-id:${id || ipKey(req)}`;
      },
    }),
    /** Mulai dan callback dihitung terpisah, masing-masing per IP. */
    google: limiter(cfg.enabled, {
      windowMs: 10 * MIN,
      limit: cfg.googlePerIp,
      keyGenerator: (req) => `google:${req.path}:${ipKey(req)}`,
    }),
    /** Menebak kode kelas: percobaan gabung per user dan per IP, plus pratinjau publik per IP. */
    classJoinUser: limiter(cfg.enabled, {
      windowMs: MIN,
      limit: cfg.classJoinPerUser,
      keyGenerator: (req) => `class-join:${req.user?.id ?? ipKey(req)}`,
    }),
    classJoinIp: limiter(cfg.enabled, {
      windowMs: MIN,
      limit: cfg.classJoinPerIp,
      keyGenerator: (req) => `class-join-ip:${ipKey(req)}`,
    }),
    classPreview: limiter(cfg.enabled, {
      windowMs: MIN,
      limit: cfg.classPreviewPerIp,
      keyGenerator: (req) => `class-preview:${ipKey(req)}`,
    }),
    api: limiter(cfg.enabled, {
      windowMs: 5 * MIN,
      limit: cfg.apiPerClient,
      keyGenerator: (req) => {
        const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
        return token ? `api-s:${createHash('sha256').update(token).digest('hex')}` : `api-ip:${ipKey(req)}`;
      },
    }),
    aiChat: limiter(cfg.enabled, {
      windowMs: MIN,
      limit: cfg.aiChatPerUser,
      keyGenerator: (req) => `ai-chat:${req.user?.id ?? ipKey(req)}`,
    }),
    /** Unggah lampiran: dokumen diurai di server, jadi dibatasi per user per jam. */
    attachUpload: limiter(cfg.enabled, {
      windowMs: 60 * MIN,
      limit: cfg.attachUploadPerUser,
      keyGenerator: (req) => `attach-upload:${req.user?.id ?? ipKey(req)}`,
    }),
    /** Pembuatan panduan memanggil AI. */
    guide: limiter(cfg.enabled, {
      windowMs: 10 * MIN,
      limit: cfg.guidePerUser,
      keyGenerator: (req) => `guide:${req.user?.id ?? ipKey(req)}`,
    }),
    pushTest: limiter(cfg.enabled, {
      windowMs: 60 * MIN,
      limit: cfg.pushTestPerUser,
      keyGenerator: (req) => `push-test:${req.user?.id ?? ipKey(req)}`,
    }),
  };
}

export type RateLimiters = ReturnType<typeof createRateLimiters>;
