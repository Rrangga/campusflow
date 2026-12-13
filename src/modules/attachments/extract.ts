/**
 * Mengenali jenis berkas dari isinya dan mengekstrak teksnya (ADR-035). Tidak ada akses jaringan.
 * Teks dibersihkan dari email dan nomor telepon sebelum disimpan.
 */
import { unzipSync } from 'fflate';
import { extractText, getDocumentProxy } from 'unpdf';

export type FileKind = 'pdf' | 'docx' | 'txt';
export type ExtractStatus = 'ok' | 'empty' | 'unsupported' | 'failed';

export interface Analyzed {
  kind: FileKind;
  mime: string;
  text: string | null;
  status: ExtractStatus;
}

const MIME: Record<FileKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
};

/** Teks yang disimpan per berkas. Cukup untuk soal dan instruksi; sisanya dipotong. */
export const MAX_STORED_CHARS = 30_000;
/** Di bawah ini dianggap kosong (mis. PDF hasil pindai). */
const MIN_USEFUL_CHARS = 20;
/** document.xml sebesar ini setelah dibuka sudah tidak wajar untuk dokumen tugas. */
const MAX_DOCX_XML_BYTES = 20 * 1024 * 1024;
const PDF_TIMEOUT_MS = 20_000;

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
const PHONE = /(?<!\d)(?:\+?62|0)[\s-]?8\d{1,3}[\s-]?\d{3,4}[\s-]?\d{3,5}(?!\d)/g;

/** Buang karakter kontrol, rapikan spasi, samarkan email dan nomor telepon, lalu potong. */
export function cleanDocumentText(raw: string): string {
  const text = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(EMAIL, '[email]')
    .replace(PHONE, '[telepon]')
    .trim();
  return text.length > MAX_STORED_CHARS ? text.slice(0, MAX_STORED_CHARS) : text;
}

const startsWith = (buf: Buffer, sig: string) => buf.subarray(0, sig.length).toString('latin1') === sig;

function decodeUtf8(buf: Buffer): string | null {
  if (buf.subarray(0, 8000).includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function docxXmlToText(xml: string): string {
  return xml
    .replace(/<w:tab\s*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
      const key = e.toLowerCase();
      if (key.startsWith('#x')) return String.fromCodePoint(Number.parseInt(key.slice(2), 16) || 0x20);
      if (key.startsWith('#')) return String.fromCodePoint(Number.parseInt(key.slice(1), 10) || 0x20);
      return ENTITIES[key] ?? '';
    });
}

/** Isi `word/document.xml`, atau null bila ZIP ini bukan dokumen Word. */
function readDocx(buf: Buffer): string | null {
  const files = unzipSync(new Uint8Array(buf), {
    filter: (f) => f.name === 'word/document.xml' && f.originalSize <= MAX_DOCX_XML_BYTES,
  });
  const xml = files['word/document.xml'];
  return xml ? new TextDecoder('utf-8').decode(xml) : null;
}

async function readPdf(buf: Buffer): Promise<string> {
  const run = async () => {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    try {
      const { text } = await extractText(pdf, { mergePages: true });
      return text;
    } finally {
      // Bebaskan memori halaman; tipe unpdf tidak mencantumkan destroy tetapi pdf.js menyediakannya.
      await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.();
    }
  };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('pdf timeout')), PDF_TIMEOUT_MS);
  });
  try {
    return await Promise.race([run(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const done = (kind: FileKind, raw: string | null): Analyzed => {
  const text = raw === null ? null : cleanDocumentText(raw);
  const status: ExtractStatus = text === null ? 'failed' : text.length < MIN_USEFUL_CHARS ? 'empty' : 'ok';
  return { kind, mime: MIME[kind], text: status === 'ok' ? text : null, status };
};

/**
 * Kenali jenis dari isi berkas (bukan dari nama atau header klien), lalu ekstrak teksnya.
 * Mengembalikan null bila jenisnya tidak didukung. Berkas yang rusak tetap diterima dengan status `failed`.
 */
export async function analyzeFile(buf: Buffer): Promise<Analyzed | null> {
  if (startsWith(buf, '%PDF-')) {
    try {
      return done('pdf', await readPdf(buf));
    } catch {
      return done('pdf', null);
    }
  }
  if (startsWith(buf, 'PK\u0003\u0004')) {
    let xml: string | null;
    try {
      xml = readDocx(buf);
    } catch {
      return null;
    }
    return xml === null ? null : done('docx', docxXmlToText(xml));
  }
  const text = decodeUtf8(buf);
  return text === null ? null : done('txt', text);
}

/** Nama berkas aman untuk disimpan dan ditampilkan; ekstensi disesuaikan dengan jenis hasil deteksi. */
export function safeFileName(raw: string, kind: FileKind): string {
  const base =
    raw
      .split(/[\\/]/)
      .pop()
      // eslint-disable-next-line no-control-regex
      ?.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
      .trim() ?? '';
  const ext = `.${kind}`;
  const stem = base.replace(/\.[^.]*$/, '') || 'dokumen';
  const keepsExt = kind === 'txt' ? Boolean(base) : base.toLowerCase().endsWith(ext);
  const name = keepsExt ? base : `${stem}${ext}`;
  if (name.length <= 120) return name;
  const dot = name.lastIndexOf('.');
  return `${name.slice(0, 120 - (name.length - dot))}${name.slice(dot)}`;
}
