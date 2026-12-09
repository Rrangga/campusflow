import { stringify } from 'csv-stringify/sync';
import { localDateString, localTimeString } from './time.js';

/** BOM UTF-8 agar Excel membaca huruf non-ASCII dengan benar. */
export const UTF8_BOM = '﻿';

export type CsvCell = string | number | null | undefined;

/**
 * Cegah CSV/formula injection: nilai yang diawali =, +, -, @, tab, atau CR diberi awalan '.
 * Angka asli (number) tidak diubah agar kolom angka tetap angka.
 */
export function safeCell(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

/** CSV RFC 4180 (semua nilai di-quote, pemisah koma, baris CRLF) dengan BOM. */
export function toCsv(header: string[], rows: CsvCell[][]): string {
  const body = stringify([header.map(safeCell), ...rows.map((r) => r.map(safeCell))], {
    quoted: true,
    quoted_empty: true,
    record_delimiter: 'windows',
  });
  return UTF8_BOM + body;
}

/** 'YYYY-MM-DD HH:mm' di zona waktu tz (default WIB). */
export function formatLocalDateTime(date: Date | null | undefined, tz = 'Asia/Jakarta'): string {
  if (!date) return '';
  return `${localDateString(date, tz)} ${localTimeString(date, tz).slice(0, 5)}`;
}

/** Slug ASCII untuk nama file (maks 40 karakter). */
export function slugify(s: string): string {
  const slug = s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return slug || 'data';
}

/** Header Content-Disposition aman untuk nama file ASCII. */
export const attachment = (filename: string) =>
  `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`;
