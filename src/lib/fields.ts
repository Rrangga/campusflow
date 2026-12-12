import { z } from 'zod';
import { parseDateString } from './time.js';

/** Teks wajib dengan pesan galat berbahasa Indonesia. */
export const reqText = (max: number, label: string) =>
  z
    .string({ error: `${label} wajib diisi` })
    .trim()
    .min(1, `${label} wajib diisi`)
    .max(max, `${label} maksimal ${max} karakter`);

/** Teks opsional: kosong atau null disimpan sebagai null. */
export const optText = (max: number, label: string) =>
  z
    .string({ error: `${label} harus berupa teks` })
    .trim()
    .max(max, `${label} maksimal ${max} karakter`)
    .nullish()
    .transform((v) => (v ? v : null));

export const timeField = (label: string) =>
  z
    .string({ error: `${label} wajib diisi` })
    .trim()
    .min(1, `${label} wajib diisi`)
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Format jam tidak valid (JJ:MM)')
    .transform((v) => v.slice(0, 5));

export const dayField = z.coerce
  .number({ error: 'Hari wajib dipilih' })
  .int('Hari tidak valid')
  .min(1, 'Hari harus Senin–Minggu')
  .max(7, 'Hari harus Senin–Minggu');

export const colorField = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Warna harus format #RRGGBB')
  .transform((v) => v.toLowerCase());

export const END_AFTER_START = 'Jam selesai harus setelah jam mulai';

export const dateField = z
  .string({ error: 'Tanggal wajib diisi' })
  .trim()
  .min(1, 'Tanggal wajib diisi')
  .refine((v) => parseDateString(v) !== null, 'Format tanggal tidak valid (YYYY-MM-DD)');
