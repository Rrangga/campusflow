import { existsSync } from 'node:fs';
import { z } from 'zod';

const bool = (def: 'true' | 'false') =>
  z
    .string()
    .trim()
    .toLowerCase()
    .default(def)
    .pipe(z.stringbool({ truthy: ['true', '1', 'yes'], falsy: ['false', '0', 'no', ''] }));

const required = (name: string) =>
  z
    .string({ error: `${name} wajib diisi` })
    .trim()
    .min(1, `${name} wajib diisi`);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_ORIGIN: required('APP_ORIGIN')
      .pipe(z.url({ protocol: /^https?$/, error: 'APP_ORIGIN harus URL http(s) yang valid' }))
      .transform((v) => new URL(v).origin),
    COOKIE_SECURE: bool('true'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    TZ_DEFAULT: z.string().trim().min(1).default('Asia/Jakarta'),
    REGISTRATION_OPEN: bool('true'),
    SCHEDULER_ENABLED: bool('true'),
    DEV_ENDPOINTS: bool('false'),
    DATABASE_URL: required('DATABASE_URL').pipe(
      z.url({ protocol: /^postgres(ql)?$/, error: 'DATABASE_URL harus URL postgres://' }),
    ),
    DATABASE_URL_TEST: z.string().trim().optional(),
    VAPID_PUBLIC_KEY: required('VAPID_PUBLIC_KEY'),
    VAPID_PRIVATE_KEY: required('VAPID_PRIVATE_KEY'),
    VAPID_SUBJECT: required('VAPID_SUBJECT').refine(
      (v) => v.startsWith('mailto:') || v.startsWith('https://'),
      'VAPID_SUBJECT harus diawali mailto: atau https://',
    ),
    DEMO_PASSWORD: z.string().optional(),
    /** Email (dipisah koma) yang otomatis menjadi admin saat app start dan saat mendaftar. */
    ADMIN_EMAILS: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean),
      )
      .pipe(z.array(z.email({ error: 'ADMIN_EMAILS harus berisi email yang valid, dipisah koma' }))),
    /** Email keluar (dipakai lupa password). false = tautan reset dibuat oleh admin. */
    EMAIL_ENABLED: bool('false'),
    SMTP_HOST: z.string().trim().default(''),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    SMTP_USER: z.string().trim().default(''),
    SMTP_PASS: z.string().default(''),
    MAIL_FROM: z.string().trim().default(''),
    APP_VERSION: z.string().default(process.env.npm_package_version ?? '1.0.0'),
  })
  .superRefine((v, ctx) => {
    if (!v.EMAIL_ENABLED) return;
    for (const key of ['SMTP_HOST', 'MAIL_FROM'] as const)
      if (!v[key])
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} wajib diisi bila EMAIL_ENABLED=true`,
        });
  });

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Konfigurasi environment tidak valid:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'EnvError';
  }
}

/** Parse & validasi env. Melempar EnvError yang menyebut nama variabel bermasalah. */
export function parseEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const name = issue.path.join('.') || '(root)';
      return issue.message.includes(name) ? issue.message : `${name}: ${issue.message}`;
    });
    throw new EnvError(issues);
  }
  return result.data;
}

/** Muat file .env (jika ada) tanpa menimpa variabel yang sudah diset. */
export function loadDotEnv(path = '.env'): void {
  if (existsSync(path)) process.loadEnvFile(path);
}

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv();
  return cached;
}

/** Hanya untuk test: ganti env yang di-cache. */
export function setEnvForTesting(env: Env | undefined): void {
  cached = env;
}
