import { generateVAPIDKeys } from 'web-push';
import { loadDotEnv } from '../src/config/env.js';

/** Siapkan process.env untuk test: DB test, tanpa scheduler, origin localhost. */
export function prepareTestEnv(): void {
  loadDotEnv();
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error('DATABASE_URL_TEST wajib diisi untuk menjalankan test (lihat .env.example).');
  }
  process.env.DATABASE_URL = testUrl;
  process.env.NODE_ENV = 'test';
  process.env.APP_ORIGIN = 'http://localhost:3000';
  process.env.COOKIE_SECURE = 'false';
  process.env.SCHEDULER_ENABLED = 'false';
  process.env.REGISTRATION_OPEN = 'true';
  process.env.DEV_ENDPOINTS = 'false';
  process.env.LOG_LEVEL = 'silent';
  process.env.VAPID_SUBJECT ||= 'mailto:test@campusflow.local';
  if (!process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) {
    const keys = generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey;
    process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  }
}
