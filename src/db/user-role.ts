/**
 * CLI: ubah peran user.
 *   npm run user:role -- <email> admin|student
 *   docker compose exec app node dist/db/user-role.js <email> admin|student
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from '../config/env.js';
import { setRoleByEmail } from '../modules/users/roles.js';
import { closeDb, initDb } from './client.js';

const ROLES = ['admin', 'student'] as const;

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  loadDotEnv();
  const [email, role] = process.argv.slice(2);
  if (!email || !ROLES.includes(role as (typeof ROLES)[number])) {
    console.error('Pemakaian: npm run user:role -- <email> admin|student');
    process.exit(1);
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('[user:role] DATABASE_URL wajib diisi.');
    process.exit(1);
  }
  initDb(url);
  try {
    const user = await setRoleByEmail(email, role as (typeof ROLES)[number]);
    if (!user) {
      console.error(`[user:role] user dengan email ${email} tidak ditemukan.`);
      process.exitCode = 1;
    } else {
      console.log(`[user:role] ${user.email} sekarang ${user.role}.`);
    }
  } catch (err) {
    console.error('[user:role] gagal:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
