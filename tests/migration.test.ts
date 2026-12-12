import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, runMigrations } from '../src/db/migrate.js';

const DB_NAME = 'campusflow_migration_test';
const adminUrl = process.env.DATABASE_URL_TEST as string;
const url = Object.assign(new URL(adminUrl), { pathname: `/${DB_NAME}` }).toString();

const USER = '11111111-1111-4111-8111-111111111111';
const ADMIN = '22222222-2222-4222-8222-222222222222';
const ASSIGNMENT = '33333333-3333-4333-8333-333333333333';

async function onAdmin(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

/** Salin folder migrasi yang jurnalnya berhenti sebelum 0003_kelas. */
function migrationsBeforeKelas(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'cf-migrations-'));
  cpSync(MIGRATIONS_DIR, dir, { recursive: true });
  const journalPath = path.join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] };
  journal.entries = journal.entries.filter((e) => e.idx < 3);
  writeFileSync(journalPath, JSON.stringify(journal));
  return dir;
}

describe('migrasi 0003_kelas pada DB berisi data', () => {
  let client: pg.Client;

  beforeAll(async () => {
    await onAdmin(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
    await onAdmin(`CREATE DATABASE ${DB_NAME}`);
    client = new pg.Client({ connectionString: url });
    await client.connect();
    const oldDir = migrationsBeforeKelas();
    try {
      await migrate(drizzle(client), { migrationsFolder: oldDir });
    } finally {
      rmSync(oldDir, { recursive: true, force: true });
    }
    await client.query(`
      INSERT INTO users (id, name, nim, email, password_hash, role) VALUES
        ('${USER}', 'Lama', '123456', 'lama@example.com', 'hash-lama', 'student'),
        ('${ADMIN}', 'Admin', '654321', 'admin@example.com', 'hash-admin', 'admin');
      INSERT INTO assignments (id, created_by, title, course, due_at, target_type) VALUES
        ('${ASSIGNMENT}', '${ADMIN}', 'Tugas admin', 'Basis Data', now() + interval '3 days', 'users');
      INSERT INTO assignment_targets VALUES ('${ASSIGNMENT}', '${USER}');
      INSERT INTO tasks (user_id, title, course, due_at, status, assignment_id) VALUES
        ('${USER}', 'Tugas admin', 'Basis Data', now() + interval '3 days', 'doing', '${ASSIGNMENT}'),
        ('${USER}', 'Tugas pribadi', 'Statistika', now() + interval '1 day', 'todo', NULL);
    `);
    await runMigrations(url);
  });

  afterAll(async () => {
    await client.end();
    await onAdmin(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  });

  it('user lama dianggap sudah onboarding dan datanya utuh', async () => {
    const { rows } = await client.query(
      'SELECT nim, password_hash, onboarded_at, email_verified_at FROM users',
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.onboarded_at instanceof Date)).toBe(true);
    expect(rows.every((r) => r.email_verified_at === null)).toBe(true);
    expect(rows.map((r) => r.password_hash).sort()).toEqual(['hash-admin', 'hash-lama']);
  });

  it('penugasan admin lama menjadi tugas pribadi dengan status tetap', async () => {
    const { rows } = await client.query('SELECT title, status, assignment_id FROM tasks ORDER BY title');
    expect(rows).toEqual([
      { title: 'Tugas admin', status: 'doing', assignment_id: null },
      { title: 'Tugas pribadi', status: 'todo', assignment_id: null },
    ]);
    const left = await client.query(
      'SELECT (SELECT count(*)::int FROM assignments) a, (SELECT count(*)::int FROM assignment_targets) t',
    );
    expect(left.rows[0]).toEqual({ a: 0, t: 0 });
  });

  it('password dan NIM boleh kosong, NIM tetap unik', async () => {
    await client.query(
      `INSERT INTO users (name, email) VALUES ('G1', 'g1@example.com'), ('G2', 'g2@example.com')`,
    );
    await expect(
      client.query(`INSERT INTO users (name, email, nim) VALUES ('G3', 'g3@example.com', '123456')`),
    ).rejects.toThrow(/unique/);
  });

  it('satu kelas hanya boleh punya satu kosma', async () => {
    const { rows } = await client.query(
      `INSERT INTO classes (name, university, faculty, study_program, join_code)
       VALUES ('A', 'U', 'F', 'P', 'ABCDEFGH') RETURNING id`,
    );
    const insert = (user: string) =>
      client.query(`INSERT INTO class_members (class_id, user_id, role) VALUES ($1, $2, 'kosma')`, [
        rows[0].id,
        user,
      ]);
    await insert(USER);
    await expect(insert(ADMIN)).rejects.toThrow(/class_members_single_kosma/);
  });
});
