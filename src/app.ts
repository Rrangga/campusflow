import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express, { type Express, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import { assetVersion, renderIndex } from './lib/assets.js';
import { logger as defaultLogger } from './lib/logger.js';
import { apiNotFound, errorHandler } from './middleware/error.js';
import { originCheck } from './middleware/origin-check.js';
import { createRateLimiters, defaultRateLimits, type RateLimitConfig } from './middleware/rate-limit.js';
import { adminGuard, adminRouter } from './modules/admin/routes.js';
import type { AiClient } from './modules/ai/providers/index.js';
import { aiRouter } from './modules/ai/routes.js';
import { attachmentsRouter } from './modules/attachments/routes.js';
import { agendaRouter } from './modules/agenda/routes.js';
import { surveyRouter, surveysAdminRouter } from './modules/surveys/routes.js';
import { assistantRouter } from './modules/assistant/routes.js';
import { googleStubRouter } from './modules/auth/google-dev.js';
import { googleRouter, type GoogleClient } from './modules/auth/google.js';
import { authRouter } from './modules/auth/routes.js';
import { calendarFeedRouter, calendarRouter } from './modules/calendar/routes.js';
import { inviteRouter } from './modules/classes/invite.js';
import { classesRouter } from './modules/classes/routes.js';
import { informationRouter } from './modules/information/routes.js';
import { devRouter } from './modules/notifications/dev-routes.js';
import { notificationsRouter, pushRouter } from './modules/notifications/routes.js';
import { legalRouter } from './modules/system/legal.js';
import { healthRouter, metaRouter } from './modules/system/routes.js';
import { scheduleRouter } from './modules/schedule/routes.js';
import { tasksRouter } from './modules/tasks/routes.js';
import { usersRouter } from './modules/users/routes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Folder `public/` di root repo (berlaku untuk src/ via tsx maupun dist/ setelah build). */
export const PUBLIC_DIR = path.resolve(here, '..', 'public');

export interface AppOptions {
  env: Env;
  logger?: Logger;
  rateLimits?: Partial<RateLimitConfig>;
  /** Pengganti OAuth2Client di test. */
  googleClient?: GoogleClient;
  /** Pengganti klien Anthropic di test. */
  aiClient?: AiClient;
}

export const CSP_DIRECTIVES = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", 'data:'],
  fontSrc: ["'self'"],
  connectSrc: ["'self'"],
  workerSrc: ["'self'"],
  manifestSrc: ["'self'"],
  frameAncestors: ["'none'"],
  baseUri: ["'self'"],
  formAction: ["'self'"],
  objectSrc: ["'none'"],
  scriptSrcAttr: ["'none'"],
  upgradeInsecureRequests: null,
};

export function createApp({
  env,
  logger = defaultLogger,
  rateLimits,
  googleClient,
  aiClient,
}: AppOptions): Express {
  const app = express();
  // DEV_ENDPOINTS (khusus dev) melonggarkan limit registrasi agar smoke test bisa diulang.
  const devOverrides: Partial<RateLimitConfig> = env.DEV_ENDPOINTS
    ? { registerPerIp: 200, passwordResetPerIp: 200 }
    : {};
  const limiters = createRateLimiters({ ...defaultRateLimits, ...devOverrides, ...rateLimits });
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.set('env', env.NODE_ENV);
  app.locals.env = env;

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: {
          ...CSP_DIRECTIVES,
          upgradeInsecureRequests: env.COOKIE_SECURE ? [] : null,
        },
      },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      strictTransportSecurity: env.COOKIE_SECURE ? { maxAge: 15552000, includeSubDomains: false } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    next();
  });
  // Jawaban AI dialirkan per potongan; kompresi akan menahannya di buffer.
  app.use(
    compression({
      filter: (req, res) =>
        !String(res.getHeader('Content-Type')).startsWith('text/event-stream') &&
        compression.filter(req, res),
    }),
  );
  app.use(healthRouter(env));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/healthz' },
      customLogLevel: (_req, res, err) =>
        err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      serializers: {
        req: (req: { method: string; url: string; id: unknown }) => ({
          id: req.id,
          method: req.method,
          // Query callback OAuth memuat kode dan state.
          url: req.url.startsWith('/api/auth/google') ? req.url.split('?')[0] : req.url,
        }),
      },
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  // --- API ---
  const api = express.Router();
  api.use(limiters.api);
  api.use(originCheck(env.APP_ORIGIN));
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  api.use(metaRouter(env));
  api.use(authRouter(env, limiters));
  api.use(googleRouter(env, limiters, googleClient));
  api.use(usersRouter(limiters));
  api.use(tasksRouter());
  api.use(classesRouter(env, limiters));
  api.use(scheduleRouter());
  api.use(agendaRouter());
  api.use(calendarRouter(env));
  api.use(assistantRouter());
  api.use(aiRouter(env, limiters, logger, aiClient));
  api.use(attachmentsRouter(env, limiters, logger, aiClient));
  api.use(informationRouter());
  api.use(pushRouter(env, limiters));
  api.use(notificationsRouter());
  api.use(surveyRouter());
  // Panel peneliti: guard dipasang sebelum semua route admin (lihat adminGuard).
  api.use(adminGuard());
  api.use(adminRouter());
  api.use(surveysAdminRouter());
  // Khusus dev: JANGAN aktifkan di produksi (lihat ADR-014 / S4-09).
  if (env.DEV_ENDPOINTS) api.use(devRouter(), googleStubRouter(env));
  app.use('/api', api);
  app.use('/api', apiNotFound);

  // Feed .ics bertoken (publik, di luar /api).
  app.use(calendarFeedRouter(env, limiters.api));

  // --- Frontend statis ---
  const version = assetVersion(PUBLIC_DIR);
  const indexHtml = renderIndex(PUBLIC_DIR, version);
  // npm run dev: public/ berubah tanpa restart, jadi jangan dibekukan.
  const dev = env.NODE_ENV === 'development';
  const index = () => (dev ? renderIndex(PUBLIC_DIR, version) : indexHtml);
  const sendIndex = (res: Response) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(index());
  };
  app.use(legalRouter(env, `/v-${version}`));
  app.use(inviteRouter(env, limiters.api, index));
  app.get('/index.html', (_req, res) => sendIndex(res));
  // /v-<hash>/js/x.js → /js/x.js. Versi yang cocok boleh di-cache selamanya; tab lama yang masih
  // memakai hash sebelumnya tetap dilayani, tetapi hasilnya tidak disimpan.
  app.use((req, res, next) => {
    const m = /^\/v-([0-9a-f]{12})(?=\/)/.exec(req.url);
    if (m) {
      req.url = req.url.slice(m[0].length);
      res.locals.assetCache = m[1] === version && !dev ? 'public, max-age=31536000, immutable' : 'no-store';
    }
    next();
  });
  // Katalog komponen public/dev/ (REDESIGN RD-03) hanya dilayani bila DEV_ENDPOINTS=true.
  if (!env.DEV_ENDPOINTS)
    app.use('/dev', (_req, res) => res.status(404).type('text/plain').send('Not found'));
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      setHeaders(res, filePath) {
        const versioned = (res as Response).locals.assetCache as string | undefined;
        if (versioned) {
          res.setHeader('Cache-Control', versioned);
          return;
        }
        if (path.basename(filePath) === 'sw.js') {
          res.setHeader('Cache-Control', 'no-cache');
          res.setHeader('Service-Worker-Allowed', '/');
          return;
        }
        if (/[\\/](fonts|icons)[\\/]/.test(filePath)) {
          res.setHeader('Cache-Control', 'public, max-age=2592000');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );
  // Fallback SPA: semua GET non-API → index.html
  app.get(/^(?!\/api\/).*/, (req, res, next) => {
    // Path berekstensi (mis. /js/x.js) yang tidak ada → 404, bukan index.html.
    if (path.extname(req.path) || !req.accepts('html')) return next();
    sendIndex(res);
  });

  app.use(errorHandler);
  return app;
}
