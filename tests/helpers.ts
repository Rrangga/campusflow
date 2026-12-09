import { randomInt, randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { parseEnv, setEnvForTesting, type Env } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { getPool } from '../src/db/client.js';
import { createLogger } from '../src/lib/logger.js';

export const ORIGIN = 'http://localhost:3000';
export type Agent = ReturnType<typeof request.agent>;

export function testEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return parseEnv({ ...process.env, ...overrides });
}

/** Buat instance app untuk test (env bisa di-override per test). */
export function createTestApp(overrides: Partial<Record<keyof Env, string>> = {}): Express {
  const env = testEnv(overrides);
  setEnvForTesting(env);
  return createApp({ env, logger: createLogger('silent') });
}

const TABLES = [
  'notifications',
  'push_subscriptions',
  'agendas',
  'class_schedules',
  'tasks',
  'sessions',
  'users',
];

/** Kosongkan semua tabel di DB test. */
export async function resetDb(): Promise<void> {
  await getPool().query(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`);
}

/** Agent supertest yang selalu mengirim header Origin yang benar (untuk lolos originCheck). */
export function agentFor(app: Express): Agent {
  return request.agent(app).set('Origin', ORIGIN);
}

export interface TestUserInput {
  name: string;
  nim: string;
  email: string;
  password: string;
}

export function makeUserInput(overrides: Partial<TestUserInput> = {}): TestUserInput {
  const n = `${Date.now()}`.slice(-8) + String(randomInt(10, 99));
  return {
    name: 'Mahasiswa Uji',
    nim: n,
    email: `user-${randomUUID().slice(0, 8)}@example.com`,
    password: 'rahasia-sekali-123',
    ...overrides,
  };
}

export interface LoggedInUser {
  agent: Agent;
  user: { id: string; email: string; nim: string; name: string };
  input: TestUserInput;
}

/** Daftarkan user baru lewat API dan kembalikan agent yang sudah login. */
export async function createUser(app: Express, overrides: Partial<TestUserInput> = {}): Promise<LoggedInUser> {
  const input = makeUserInput(overrides);
  const agent = agentFor(app);
  const res = await agent.post('/api/auth/register').send(input);
  if (res.status !== 201) {
    throw new Error(`register gagal: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.user, input };
}
