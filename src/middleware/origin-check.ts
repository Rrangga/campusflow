import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Perlindungan CSRF untuk /api: metode non-GET wajib membawa Origin (atau Referer)
 * yang sama dengan APP_ORIGIN, dan body (jika ada) wajib application/json.
 */
export function originCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    let ok = false;
    if (origin) {
      ok = origin === appOrigin;
    } else {
      const referer = req.get('referer');
      if (referer) {
        try {
          ok = new URL(referer).origin === appOrigin;
        } catch {
          ok = false;
        }
      }
    }
    if (!ok) throw new AppError(403, 'FORBIDDEN', 'Permintaan ditolak: asal (origin) tidak valid.');

    const length = Number(req.get('content-length') ?? 0);
    const hasBody = length > 0 || req.get('transfer-encoding') !== undefined;
    if (hasBody && !req.is('application/json')) {
      throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Data harus dikirim sebagai JSON.');
    }
    next();
  };
}
