import { EnvError, getEnv, loadDotEnv } from './config/env.js';

loadDotEnv();

let env;
try {
  env = getEnv();
} catch (err) {
  if (err instanceof EnvError) {
    console.error(`[campusflow] ${err.message}\nLihat .env.example untuk daftar variabel.`);
    process.exit(1);
  }
  throw err;
}

const { createApp } = await import('./app.js');
const { createLogger } = await import('./lib/logger.js');
const { initDb, closeDb } = await import('./db/client.js');

const logger = createLogger(env.LOG_LEVEL);
initDb(env.DATABASE_URL);

if (env.ADMIN_EMAILS.length) {
  const { applyAdminEmails } = await import('./modules/users/roles.js');
  try {
    const promoted = await applyAdminEmails(env.ADMIN_EMAILS);
    logger.info({ admins: env.ADMIN_EMAILS.length, promoted: promoted.length }, 'ADMIN_EMAILS diterapkan');
  } catch (err) {
    logger.error({ err }, 'gagal menerapkan ADMIN_EMAILS');
  }
}
if (!env.EMAIL_ENABLED && env.NODE_ENV === 'production')
  logger.warn('EMAIL_ENABLED=false: lupa password lewat email tidak tersedia');
const app = createApp({ env, logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, origin: env.APP_ORIGIN }, `listening on ${env.PORT}`);
});

const { startScheduler } = await import('./modules/notifications/scheduler.js');
const jobs = env.SCHEDULER_ENABLED ? startScheduler(logger) : [];
if (!env.SCHEDULER_ENABLED) logger.warn('scheduler nonaktif (SCHEDULER_ENABLED=false)');

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');
  for (const job of jobs) void job.stop();
  server.close(() => {
    void closeDb().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 10_000).unref();
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
