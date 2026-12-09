import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from '../src/config/env.js';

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
