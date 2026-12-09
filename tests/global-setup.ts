import { runMigrations } from '../src/db/migrate.js';
import { prepareTestEnv } from './test-env.js';

export default async function setup(): Promise<void> {
  prepareTestEnv();
  await runMigrations(process.env.DATABASE_URL as string);
}
