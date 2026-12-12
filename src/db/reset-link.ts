/**
 * CLI: buat tautan reset password (mis. saat satu-satunya admin lupa password).
 *   npm run user:reset-link -- <email|nim>
 *   docker compose exec app node dist/db/reset-link.js <email|nim>
 */
import { getEnv, loadDotEnv } from '../config/env.js';
import { createAdminResetLink } from '../modules/auth/reset.js';
import { findUserByIdentifier } from '../modules/auth/service.js';
import { closeDb, initDb } from './client.js';

loadDotEnv();
const identifier = process.argv[2];
if (!identifier) {
  console.error('Pemakaian: npm run user:reset-link -- <email|nim>');
  process.exit(1);
}
try {
  const env = getEnv();
  initDb(env.DATABASE_URL);
  const user = await findUserByIdentifier(identifier);
  if (!user) throw new Error(`pengguna ${identifier} tidak ditemukan.`);
  const { url } = await createAdminResetLink(env.APP_ORIGIN, user.id);
  console.log(`Tautan reset untuk ${user.email} (berlaku 24 jam, sekali pakai):\n${url}`);
} catch (err) {
  console.error('[user:reset-link]', err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await closeDb();
}
