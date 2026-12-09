/**
 * Asisten berbasis aturan: normalisasi teks Indonesia sederhana + deteksi intent.
 * Murni (tanpa DB) agar mudah di-unit-test.
 */

export type Intent =
  | 'next_deadline'
  | 'tasks_this_week'
  | 'overdue'
  | 'schedule_today'
  | 'schedule_tomorrow'
  | 'progress'
  | 'announcements'
  | 'greeting'
  | 'help';

/** Frasa multi-kata diganti token tunggal sebelum pemetaan sinonim per kata. */
const PHRASES: Array<[RegExp, string]> = [
  [/\b(minggu|pekan) (ini|sekarang)\b/g, 'mingguini'],
  [/\b7 hari (ke depan|kedepan|lagi)\b/g, 'mingguini'],
  [/\b(hari ini|skrg|sekarang)\b/g, 'hariini'],
  [/\b(lewat deadline|lewat tenggat|sudah lewat|udah lewat)\b/g, 'terlambat'],
  [/\b(bisa apa|apa saja yang bisa|cara pakai)\b/g, 'bantuan'],
  [/\bselamat (pagi|siang|sore|malam)\b/g, 'halo'],
];

/** Sinonim per kata → kata kunci kanonik. */
const SYNONYMS: Record<string, string> = {
  pr: 'tugas',
  tugas: 'tugas',
  tugasku: 'tugas',
  assignment: 'tugas',
  task: 'tugas',
  laporan: 'tugas',
  deadline: 'deadline',
  deadlines: 'deadline',
  dl: 'deadline',
  tenggat: 'deadline',
  kuliah: 'jadwal',
  kelas: 'jadwal',
  jadwal: 'jadwal',
  matkul: 'jadwal',
  besok: 'besok',
  bsk: 'besok',
  esok: 'besok',
  terlambat: 'terlambat',
  telat: 'terlambat',
  overdue: 'terlambat',
  terlewat: 'terlambat',
  progres: 'progres',
  progress: 'progres',
  kemajuan: 'progres',
  statistik: 'progres',
  produktivitas: 'progres',
  rekap: 'progres',
  pengumuman: 'pengumuman',
  informasi: 'pengumuman',
  info: 'pengumuman',
  berita: 'pengumuman',
  beasiswa: 'pengumuman',
  halo: 'halo',
  hai: 'halo',
  hi: 'halo',
  hello: 'halo',
  hallo: 'halo',
  hey: 'halo',
  pagi: 'halo',
  assalamualaikum: 'halo',
  bantuan: 'bantuan',
  bantu: 'bantuan',
  help: 'bantuan',
  tolong: 'bantuan',
  panduan: 'bantuan',
};

/** lowercase, hapus tanda baca, rapikan spasi, ganti frasa, petakan sinonim. */
export function normalize(text: string): string[] {
  let s = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [re, token] of PHRASES) s = s.replace(re, token);
  return s
    .split(' ')
    .filter(Boolean)
    .map((w) => SYNONYMS[w] ?? w);
}

/** Tentukan intent dari pesan; urutan aturan = prioritas. */
export function detectIntent(text: string): Intent {
  const words = new Set(normalize(text));
  const has = (w: string) => words.has(w);
  const aboutTasks = has('tugas') || has('deadline');

  if (has('terlambat')) return 'overdue';
  if (has('jadwal') && !aboutTasks) return has('besok') ? 'schedule_tomorrow' : 'schedule_today';
  if (aboutTasks && has('mingguini')) return 'tasks_this_week';
  if (has('progres') || (has('ringkasan') && aboutTasks)) return 'progress';
  if (aboutTasks) return 'next_deadline';
  if (has('pengumuman') || has('ringkas') || has('ringkasan')) return 'announcements';
  if (has('besok')) return 'schedule_tomorrow';
  if (has('bantuan')) return 'help';
  if (has('halo') || has('terima') || has('makasih') || has('thanks')) return 'greeting';
  return 'help';
}
