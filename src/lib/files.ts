/** Helper validasi magic-bytes berkas, Content-Disposition aman, dan normalisasi nomor WhatsApp. */
import type { Request } from 'express';
import { AppError, validationError } from './errors.js';

export const MB = 1024 * 1024;

const startsWith = (buf: Buffer, bytes: number[]) =>
  buf.length >= bytes.length && bytes.every((b, i) => buf[i] === b);

/** Deteksi tipe gambar aman dari magic bytes (JPEG, PNG, WebP). */
export function detectImageMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

export function isPdfBuffer(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';
}

/** Deteksi jenis berkas bukti izin (PDF, JPEG, PNG, WebP). */
export function detectProofMime(buf: Buffer): { mime: string; ext: string } | null {
  if (isPdfBuffer(buf)) return { mime: 'application/pdf', ext: 'pdf' };
  const img = detectImageMime(buf);
  if (img === 'image/jpeg') return { mime: img, ext: 'jpg' };
  if (img === 'image/png') return { mime: img, ext: 'png' };
  if (img === 'image/webp') return { mime: img, ext: 'webp' };
  return null;
}

/** Deteksi jenis berkas materi kuliah (PDF, DOCX/PPTX/ZIP Office, gambar, atau teks UTF-8). */
export function detectMaterialMime(buf: Buffer, rawName: string): { mime: string; ext: string } | null {
  if (isPdfBuffer(buf)) return { mime: 'application/pdf', ext: 'pdf' };
  const img = detectImageMime(buf);
  if (img === 'image/jpeg') return { mime: img, ext: 'jpg' };
  if (img === 'image/png') return { mime: img, ext: 'png' };
  if (img === 'image/webp') return { mime: img, ext: 'webp' };
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04])) {
    const lower = rawName.toLowerCase();
    if (lower.endsWith('.pptx'))
      return {
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        ext: 'pptx',
      };
    if (lower.endsWith('.docx'))
      return {
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ext: 'docx',
      };
    return { mime: 'application/zip', ext: 'zip' };
  }
  if (!buf.subarray(0, 8000).includes(0)) {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buf);
      return { mime: 'text/plain', ext: 'txt' };
    } catch {
      return null;
    }
  }
  return null;
}

export function cleanFileName(raw: string, ext: string): string {
  const base =
    raw
      .split(/[\\/]/)
      .pop()
      // eslint-disable-next-line no-control-regex
      ?.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
      .trim() ?? '';
  const suffix = `.${ext}`;
  const stem = base.replace(/\.[^.]*$/, '') || 'berkas';
  const name = base.toLowerCase().endsWith(suffix) ? base : `${stem}${suffix}`;
  return name.length <= 160 ? name : `${name.slice(0, 160 - suffix.length)}${suffix}`;
}

export function headerFileName(req: Request): string {
  const raw = req.get('x-file-name') ?? '';
  try {
    return decodeURIComponent(raw).slice(0, 300);
  } catch {
    return raw.slice(0, 300);
  }
}

export function rawBodyBuffer(req: Request, maxMb: number): Buffer {
  if (!Buffer.isBuffer(req.body))
    throw new AppError(
      415,
      'UNSUPPORTED_MEDIA_TYPE',
      'Kirim isi berkas dengan Content-Type application/octet-stream.',
    );
  if (!req.body.length) throw validationError({ file: 'Berkas kosong' }, 'Berkas kosong.');
  if (req.body.length > maxMb * MB)
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', `Ukuran berkas maksimal ${maxMb} MB.`);
  return req.body;
}

export function attachmentDisposition(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

/**
 * Normalisasi nomor WhatsApp Indonesia/internasional ke digit saja berawalan kode negara (`62...`).
 * Kosong -> null. Tidak valid -> lempar error validasi.
 */
export function normalizeWhatsapp(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  if (!/^[1-9]\d{8,14}$/.test(digits)) {
    throw validationError(
      { whatsapp: 'Masukkan nomor WhatsApp yang valid (mis. 081234567890 atau 6281234567890)' },
      'Nomor WhatsApp tidak valid.',
    );
  }
  return digits;
}
