import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers.js';

const app = createTestApp();
const PUBLIC = path.resolve(import.meta.dirname, '../public');

async function listFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(p)));
    else out.push(p);
  }
  return out;
}

async function precacheList(): Promise<string[]> {
  const sw = await readFile(path.join(PUBLIC, 'sw.js'), 'utf8');
  const block = /const SHELL = \[([\s\S]*?)\];/.exec(sw)?.[1] ?? '';
  return [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
}

describe('PWA', () => {
  it('/sw.js dilayani dengan no-cache dan Service-Worker-Allowed', async () => {
    const res = await request(app).get('/sw.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers['service-worker-allowed']).toBe('/');
  });

  it('manifest valid dan semua ikonnya ada', async () => {
    const res = await request(app).get('/manifest.webmanifest');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/manifest\+json/);
    const m = JSON.parse(res.text);
    expect(m).toMatchObject({
      name: 'CampusFlow',
      short_name: 'CampusFlow',
      start_url: '/#dashboard',
      display: 'standalone',
      theme_color: '#FBF7F1',
      background_color: '#FBF7F1',
    });
    expect(m.icons.some((i: { purpose: string }) => i.purpose === 'maskable')).toBe(true);
    for (const icon of m.icons) {
      const r = await request(app).get(icon.src);
      expect(r.status, icon.src).toBe(200);
      expect(r.headers['content-type']).toBe('image/png');
    }
  });

  it('index.html menunjuk aset berversi yang boleh di-cache selamanya; versi lama tidak disimpan', async () => {
    for (const url of ['/', '/index.html', '/halaman-apa-saja']) {
      const res = await request(app).get(url).set('Accept', 'text/html');
      expect(res.headers['cache-control']).toBe('no-cache');
      const links = [...res.text.matchAll(/(?:href|src)="(\/[^"#?]+\.(?:js|css|png|svg|webmanifest))"/g)].map(
        (m) => m[1]!,
      );
      expect(links.length).toBeGreaterThan(10);
      for (const link of links) expect(link).toMatch(/^\/v-[0-9a-f]{12}\//);
      if (url !== '/') continue;
      for (const link of links) {
        const asset = await request(app).get(link);
        expect(asset.status, link).toBe(200);
        expect(asset.headers['cache-control']).toContain('immutable');
      }
    }
    const stale = await request(app).get('/v-000000000000/js/main.js');
    expect(stale.status).toBe(200);
    expect(stale.headers['cache-control']).toBe('no-store');
    for (const path of ['js/tidak-ada.js', 'dev/components.html'])
      expect((await request(app).get(`/v-000000000000/${path}`)).status, path).toBe(404);
  });

  it('modulepreload di index.html menunjuk modul yang ada dan ikut di-precache', async () => {
    const html = await readFile(path.join(PUBLIC, 'index.html'), 'utf8');
    const hrefs = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs.length).toBeGreaterThan(0);
    const shell = await precacheList();
    for (const href of hrefs) expect(shell, href).toContain(href);
  });

  it('precache memuat semua modul JS dan setiap entri tersedia', async () => {
    const shell = await precacheList();
    const js = (await listFiles(path.join(PUBLIC, 'js'))).map(
      (f) => '/' + path.relative(PUBLIC, f).split(path.sep).join('/'),
    );
    for (const f of js) expect(shell, `${f} belum ada di SHELL sw.js`).toContain(f);
    for (const url of shell) {
      const r = await request(app).get(url);
      expect(r.status, url).toBe(200);
    }
    expect(shell.some((u) => u.startsWith('/api/'))).toBe(false);
  });

  it('file statis yang tidak ada → 404 (bukan index.html); rute SPA tetap index.html', async () => {
    expect((await request(app).get('/js/tidak-ada.js')).status).toBe(404);
    const spa = await request(app).get('/tasks').set('Accept', 'text/html');
    expect(spa.status).toBe(200);
    expect(spa.text).toMatch(/<link rel="manifest" href="\/v-[0-9a-f]{12}\/manifest\.webmanifest">/);
  });
});

describe('Katalog komponen dev (REDESIGN RD-03)', () => {
  it('/dev/components.html 404 bila DEV_ENDPOINTS=false', async () => {
    const res = await request(createTestApp({ DEV_ENDPOINTS: 'false' })).get('/dev/components.html');
    expect(res.status).toBe(404);
  });
  it('/dev/components.html dilayani bila DEV_ENDPOINTS=true', async () => {
    const res = await request(createTestApp({ DEV_ENDPOINTS: 'true' })).get('/dev/components.html');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Komponen dasar');
  });
});
