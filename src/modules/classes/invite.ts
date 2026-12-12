import { Router, type RequestHandler } from 'express';
import type { Env } from '../../config/env.js';
import type { Class } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { escapeHtml } from '../../lib/html.js';
import { classByCode } from './service.js';

const meta = (property: string, content: string) =>
  `<meta property="${property}" content="${escapeHtml(content)}">`;

/** index.html dengan Open Graph kelas dan pengalihan ke halaman gabung; aplikasinya sendiri tidak dijalankan. */
function renderInvite(indexHtml: string, origin: string, cls: Class | null): string {
  const title = cls ? `Gabung kelas ${cls.name} di CampusFlow` : 'CampusFlow — Asisten Akademik';
  const description = cls
    ? [cls.university, cls.studyProgram, cls.term].filter(Boolean).join(' · ')
    : 'Tugas, jadwal, info dari PJ, dan kehadiran dosen dalam satu tempat.';
  const target = cls ? `/#join/${cls.joinCode}` : '/';
  const head = [
    `<meta http-equiv="refresh" content="0;url=${escapeHtml(target)}">`,
    '<meta name="robots" content="noindex">',
    meta('og:type', 'website'),
    meta('og:site_name', 'CampusFlow'),
    meta('og:title', title),
    meta('og:description', description),
    meta('og:image', `${origin}/icons/icon-512.png`),
    meta('og:url', cls ? `${origin}/j/${cls.joinCode}` : origin),
  ].join('');
  // Pengganti berupa fungsi: isi kelas boleh memuat `$&` dan sejenisnya.
  return indexHtml
    .replace(/<script type="module"[^>]*><\/script>/, '')
    .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
    .replace(
      /<meta name="description"[^>]*>/,
      () => `<meta name="description" content="${escapeHtml(description)}">`,
    )
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>${head}`);
}

/** `GET /j/:code`: tautan ajakan publik dengan pratinjau yang benar di WhatsApp dan sejenisnya. */
export function inviteRouter(env: Env, limit: RequestHandler, indexHtml: () => string): Router {
  const router = Router();
  router.get('/j/:code', limit, async (req, res) => {
    const cls = await classByCode(req.params.code).catch((err: unknown) => {
      if (err instanceof AppError && err.status === 404) return null;
      throw err;
    });
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(renderInvite(indexHtml(), env.APP_ORIGIN, cls));
  });
  return router;
}
