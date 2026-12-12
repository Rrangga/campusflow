import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Koneksi biasa atau transaksi. */
export type DbLike = Db | Tx;

let pool: pg.Pool | undefined;
let db: Db | undefined;

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
}

/** Inisialisasi koneksi global (dipanggil sekali oleh server/test). */
export function initDb(connectionString: string): Db {
  if (db) return db;
  pool = createPool(connectionString);
  pool.on('error', () => {
    /* error koneksi idle ditangani saat query berikutnya */
  });
  db = drizzle(pool, { schema });
  return db;
}

export function getDb(): Db {
  if (!db) throw new Error('Database belum diinisialisasi (panggil initDb).');
  return db;
}

export function getPool(): pg.Pool {
  if (!pool) throw new Error('Database belum diinisialisasi (panggil initDb).');
  return pool;
}

export async function closeDb(): Promise<void> {
  const p = pool;
  pool = undefined;
  db = undefined;
  await p?.end();
}
