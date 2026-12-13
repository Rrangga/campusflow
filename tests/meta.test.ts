import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

describe('GET /api/meta: flag fitur opsional', () => {
  it('tanpa kredensial → Google dan AI nonaktif', async () => {
    const res = await request(createTestApp()).get('/api/meta').expect(200);
    expect(res.body).toMatchObject({ googleLogin: false, ai: { fast: false, deep: false } });
  });

  it('kredensial terisi → aktif, tanpa membocorkan nilainya', async () => {
    const res = await request(
      createTestApp({
        GOOGLE_CLIENT_ID: 'client-uji',
        GOOGLE_CLIENT_SECRET: 'secret-uji',
        ANTHROPIC_API_KEY: 'kunci-uji',
      }),
    )
      .get('/api/meta')
      .expect(200);
    expect(res.body).toMatchObject({ googleLogin: true, ai: { fast: true, deep: true } });
    expect(JSON.stringify(res.body)).not.toMatch(/client-uji|secret-uji|kunci-uji/);
  });
});
