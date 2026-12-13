import { randomInt, randomUUID } from 'node:crypto';
import type { Express } from 'express';
import request from 'supertest';
import { parseEnv, setEnvForTesting, type Env } from '../src/config/env.js';
import { createApp, type AppOptions } from '../src/app.js';
import type { RateLimitConfig } from '../src/middleware/rate-limit.js';
import { getPool } from '../src/db/client.js';
import { createLogger } from '../src/lib/logger.js';

export const ORIGIN = 'http://localhost:3000';
export type Agent = ReturnType<typeof request.agent>;

export function testEnv(overrides: Partial<Record<keyof Env, string>> = {}): Env {
  return parseEnv({ ...process.env, ...overrides });
}

/** Limit longgar untuk test biasa (test rate limit memakai nilai default). */
export const relaxedLimits: Partial<RateLimitConfig> = {
  loginPerIp: 10_000,
  loginPerIdentifier: 10_000,
  registerPerIp: 10_000,
  passwordResetPerIp: 10_000,
  googlePerIp: 10_000,
  classJoinPerUser: 10_000,
  classJoinPerIp: 10_000,
  classPreviewPerIp: 10_000,
  apiPerClient: 100_000,
  pushTestPerUser: 10_000,
  aiChatPerUser: 10_000,
  attachUploadPerUser: 10_000,
  guidePerUser: 10_000,
};

/** Buat instance app untuk test (env & rate limit bisa di-override per test). */
export function createTestApp(
  overrides: Partial<Record<keyof Env, string>> = {},
  rateLimits: Partial<RateLimitConfig> = relaxedLimits,
  clients: Pick<AppOptions, 'googleClient' | 'aiClient'> = {},
): Express {
  const env = testEnv(overrides);
  setEnvForTesting(env);
  return createApp({ env, logger: createLogger('silent'), rateLimits, ...clients });
}

const TABLES = [
  'ai_app_usage',
  'ai_usage',
  'ai_messages',
  'ai_conversations',
  'attendance_confirmations',
  'attendance_reports',
  'course_calendar_overrides',
  'student_attendance',
  'course_exams',
  'course_materials',
  'task_guides',
  'task_attachments',
  'course_posts',
  'course_pjs',
  'class_course_meetings',
  'class_courses',
  'class_members',
  'classes',
  'user_identities',
  'survey_prompts',
  'survey_responses',
  'surveys',
  'assignment_targets',
  'notifications',
  'push_subscriptions',
  'agendas',
  'class_schedules',
  'tasks',
  'assignments',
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

let nimCounter = 0;

export function makeUserInput(
  overrides: Partial<TestUserInput> & Record<string, unknown> = {},
): TestUserInput & Record<string, unknown> {
  const n = String(randomInt(100_000_000, 999_999_999)) + String(nimCounter++).padStart(4, '0');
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
export async function createUser(
  app: Express,
  overrides: Partial<TestUserInput> & Record<string, unknown> = {},
): Promise<LoggedInUser> {
  const input = makeUserInput(overrides);
  const agent = agentFor(app);
  const res = await agent.post('/api/auth/register').send(input);
  if (res.status !== 201) {
    throw new Error(`register gagal: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return { agent, user: res.body.user, input };
}

export interface TestClass {
  id: string;
  code: string;
  kosma: LoggedInUser;
}

export const classInput = (overrides: Record<string, unknown> = {}) => ({
  name: 'IF-5A',
  university: 'UIN Sunan Gunung Djati Bandung',
  faculty: 'Sains dan Teknologi',
  studyProgram: 'Teknik Informatika',
  ...overrides,
});

/** Kelas baru dengan kosma yang sudah login. */
export async function createClassWith(
  app: Express,
  overrides: Record<string, unknown> = {},
  kosma?: LoggedInUser,
): Promise<TestClass> {
  const owner = kosma ?? (await createUser(app, { name: 'Kosma Uji' }));
  const res = await owner.agent.post('/api/classes').send(classInput(overrides));
  if (res.status !== 201) throw new Error(`buat kelas gagal: ${res.status} ${JSON.stringify(res.body)}`);
  return { id: res.body.class.id, code: res.body.class.joinCode, kosma: owner };
}

/** User baru yang sudah bergabung ke kelas. */
export async function joinAs(app: Express, cls: TestClass, name = 'Anggota Uji'): Promise<LoggedInUser> {
  const member = await createUser(app, { name });
  const res = await member.agent.post('/api/classes/join').send({ code: cls.code });
  if (res.status !== 200) throw new Error(`gabung gagal: ${res.status} ${JSON.stringify(res.body)}`);
  return member;
}

export async function createCourseIn(
  cls: TestClass,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; name: string }> {
  const res = await cls.kosma.agent
    .post(`/api/classes/${cls.id}/courses`)
    .send({ name: 'Basis Data', ...overrides });
  if (res.status !== 201) throw new Error(`mata kuliah gagal: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.course;
}
