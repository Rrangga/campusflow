import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClassWith, createTestApp, resetDb } from './helpers.js';

let app: Express;
beforeAll(() => {
  app = createTestApp({ APP_ORIGIN: 'http://localhost:3000' });
});
beforeEach(resetDb);

describe('GET /j/:code', () => {
  it('kode valid: Open Graph kelas dan pengalihan, tanpa data anggota dan tanpa script inline', async () => {
    const cls = await createClassWith(app, { term: 'Semester 5' });
    const res = await request(app).get(`/j/${cls.code.toLowerCase()}`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('<title>Gabung kelas IF-5A di CampusFlow</title>');
    expect(res.text).toContain('property="og:title" content="Gabung kelas IF-5A di CampusFlow"');
    expect(res.text).toContain(
      'property="og:description" content="UIN Sunan Gunung Djati Bandung · Teknik Informatika · Semester 5"',
    );
    expect(res.text).toContain('property="og:image" content="http://localhost:3000/icons/icon-512.png"');
    expect(res.text).toContain(`property="og:url" content="http://localhost:3000/j/${cls.code}"`);
    expect(res.text).toContain(`http-equiv="refresh" content="0;url=/#join/${cls.code}"`);
    expect(res.text).not.toContain('Kosma Uji');
    expect(res.text).not.toContain(cls.kosma.input.nim);
    expect(res.text).not.toMatch(/<script(?![^>]*\ssrc=)/);
    expect(res.text).not.toContain('/js/main.js');
  });

  it('isi kelas di-escape, termasuk pola pengganti $&', async () => {
    const cls = await createClassWith(app, { name: `"><script>x</script>$&`, studyProgram: 'A&B "C"' });
    const { text } = await request(app).get(`/j/${cls.code}`);
    expect(text).not.toContain('<script>x');
    expect(text).toContain('&lt;script&gt;x&lt;/script&gt;$&amp; di CampusFlow</title>');
    expect(text).toContain('A&amp;B &quot;C&quot;');
  });

  it('kode salah: Open Graph umum dan kembali ke beranda', async () => {
    for (const code of ['AAAAAAAA', 'x', '%3Cscript%3E']) {
      const res = await request(app).get(`/j/${code}`);
      expect(res.status).toBe(200);
      expect(res.text).toContain('http-equiv="refresh" content="0;url=/"');
      expect(res.text).toContain('property="og:title" content="CampusFlow');
      expect(res.text).not.toContain('<script>');
    }
  });
});
