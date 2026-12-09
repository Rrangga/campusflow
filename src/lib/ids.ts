import { notFound } from './errors.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

/** Pastikan parameter id berupa UUID; selain itu anggap tidak ditemukan (404). */
export function requireUuid(v: unknown, message?: string): string {
  if (!isUuid(v)) throw notFound(message);
  return v.toLowerCase();
}
