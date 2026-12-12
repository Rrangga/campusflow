import { describe, expect, it } from 'vitest';
import { aiEnabled, EnvError, googleLoginEnabled, parseEnv } from '../src/config/env.js';

const base = {
  APP_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  VAPID_SUBJECT: 'mailto:a@b.c',
};

describe('ADM-01 ADMIN_EMAILS', () => {
  it('opsional: kosong → daftar kosong', () => {
    expect(parseEnv(base).ADMIN_EMAILS).toEqual([]);
  });

  it('dipisah koma, di-trim dan lowercase', () => {
    const env = parseEnv({ ...base, ADMIN_EMAILS: ' Dosen@Kampus.ac.id, asisten@kampus.ac.id ,' });
    expect(env.ADMIN_EMAILS).toEqual(['dosen@kampus.ac.id', 'asisten@kampus.ac.id']);
  });

  it('email tidak valid → gagal start dengan pesan yang menyebut ADMIN_EMAILS', () => {
    expect(() => parseEnv({ ...base, ADMIN_EMAILS: 'bukan-email' })).toThrow(EnvError);
    try {
      parseEnv({ ...base, ADMIN_EMAILS: 'a@b.c,bukan-email' });
    } catch (err) {
      expect((err as EnvError).issues.join(' ')).toContain('ADMIN_EMAILS');
    }
  });
});

describe('KLS-01 env Google, AI, dan kelas', () => {
  it('semua opsional; nilai kosong dari compose memakai default', () => {
    const env = parseEnv({ ...base, AI_MODEL_FAST: '', AI_DAILY_POINTS: '', CLASS_MAX_MEMBERS: ' ' });
    expect(googleLoginEnabled(env)).toBe(false);
    expect(aiEnabled(env)).toBe(false);
    expect(env).toMatchObject({
      AI_MODEL_FAST: 'claude-haiku-5-5',
      AI_MODEL_DEEP: 'claude-sonnet-5-5',
      AI_DAILY_POINTS: 30,
      AI_MONTHLY_BUDGET_USD: 20,
      AI_MAX_CONCURRENT: 8,
      CLASS_MAX_PER_USER: 5,
      CLASS_MAX_OWNED: 3,
      CLASS_MAX_MEMBERS: 200,
      SUPPORT_EMAIL: '',
    });
  });

  it('login Google butuh client id dan secret', () => {
    expect(googleLoginEnabled(parseEnv({ ...base, GOOGLE_CLIENT_ID: 'id' }))).toBe(false);
    expect(googleLoginEnabled(parseEnv({ ...base, GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 's' }))).toBe(
      true,
    );
  });

  it('SUPPORT_EMAIL tidak valid → pesan menyebut namanya', () => {
    expect(() => parseEnv({ ...base, SUPPORT_EMAIL: 'bukan' })).toThrow(/SUPPORT_EMAIL/);
  });
});
