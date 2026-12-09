import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createTestApp, createUser, resetDb } from './helpers.js';

const app = createTestApp();

beforeAll(async () => {
  await resetDb();
});

describe('GET /api/information', () => {
  it('401 tanpa sesi', async () => {
    expect((await request(app).get('/api/information')).status).toBe(401);
  });

  it('mengembalikan data contoh (sample: true), terbaru dulu', async () => {
    const { agent } = await createUser(app);
    const res = await agent.get('/api/information');
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ date: string; sample: boolean; url: string | null }>;
    expect(items.length).toBeGreaterThanOrEqual(4);
    expect(items.every((i) => i.sample === true)).toBe(true);
    expect(items.map((i) => i.date)).toEqual([...items.map((i) => i.date)].sort().reverse());
    expect(items.every((i) => i.url === null || i.url.startsWith('https://'))).toBe(true);
    expect(items[0]).toMatchObject({
      id: expect.any(String),
      category: expect.any(String),
      title: expect.any(String),
      source: expect.any(String),
      summary: expect.any(String),
    });
  });

  it('filter kategori dan validasi kategori tak dikenal', async () => {
    const { agent } = await createUser(app);
    const res = await agent.get('/api/information?category=Beasiswa');
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.items.every((i: { category: string }) => i.category === 'Beasiswa')).toBe(true);
    const bad = await agent.get('/api/information?category=Hacker');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('VALIDATION_ERROR');
  });
});
