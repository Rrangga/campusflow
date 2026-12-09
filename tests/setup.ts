import { afterAll } from 'vitest';
import { closeDb, initDb } from '../src/db/client.js';
import { prepareTestEnv } from './test-env.js';

prepareTestEnv();
initDb(process.env.DATABASE_URL as string);

afterAll(async () => {
  await closeDb();
});
