import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

describe('GET /healthz', () => {
  it('mengembalikan status ok saat DB tersedia', async () => {
    const app = createTestApp();
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', db: 'ok' });
  });

  it('API tidak dikenal → 404 JSON', async () => {
    const app = createTestApp();
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('CSP tetap hanya origin sendiri walau login Google dan AI aktif', async () => {
    const app = createTestApp({
      GOOGLE_CLIENT_ID: 'id-uji',
      GOOGLE_CLIENT_SECRET: 'rahasia-uji',
      ANTHROPIC_API_KEY: 'kunci-uji',
    });
    expect((await request(app).get('/api/meta')).body).toMatchObject({
      googleLogin: true,
      ai: { fast: true, deep: true },
    });
    const csp = (await request(app).get('/')).headers['content-security-policy'];
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toMatch(/https?:|unsafe|\*/);
  });
});
