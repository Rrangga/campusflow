/** Konteks mahasiswa untuk prompt. Tidak pernah memuat nama, NIM, atau email. */
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { assignments, coursePosts, type Task, type User } from '../../db/schema.js';
import { clip } from '../../lib/text.js';
import { formatDateShort, formatDueShort, localTimeString, zonedParts } from '../../lib/time.js';
import { listSchedule } from '../schedule/service.js';
import { listTasks } from '../tasks/service.js';
import { publishedGuideBody } from '../attachments/guide.js';
import { documentTexts, type DocumentText } from '../attachments/service.js';

const MAX_COURSES = 10;
const MAX_TASKS = 15;
const MAX_DESCRIPTION = 1000;
const MAX_PINNED = 3;
const MAX_PINNED_CHARS = 800;
/** Batas dokumen dan panduan di prompt. Kuota gratis Groq 8.000 token per menit, jadi dijaga kecil. */
export const MAX_DOC_CHARS = 6000;
export const MAX_DOC_CHARS_WITH_GUIDE = 4000;
export const MAX_GUIDE_CHARS = 3000;

const STATUS = { todo: 'belum', doing: 'proses', done: 'selesai' } as const;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** Buang tag konteks agar teks user/PJ tidak bisa menutup blok, dan samarkan alamat email. */
export const cleanContext = (s: string) =>
  s
    .replace(/<\s*\/?\s*(?:konteks_mahasiswa|dokumen_tugas|panduan_tugas)[^>]*>?/gi, '')
    .replace(EMAIL, '[email]');

const line = (s: string) => cleanContext(s).replace(/\s+/g, ' ').trim();

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Samarkan identitas user sendiri bila ikut terketik di pesan, judul tugas, atau deskripsi. */
export function redactIdentity(
  user: Pick<User, 'name' | 'nim' | 'email'> & { whatsapp?: string | null },
  text: string,
): string {
  const full = user.name.trim().length >= 3 ? escapeRegExp(user.name.trim()).replace(/\s+/g, '\\s+') : null;
  let out = text.replace(new RegExp(escapeRegExp(user.email), 'gi'), '[email]');
  if (user.nim) out = out.replace(new RegExp(`(?<!\\d)${escapeRegExp(user.nim)}(?!\\d)`, 'g'), '[nim]');
  if (user.whatsapp)
    out = out.replace(new RegExp(`(?<!\\d)${escapeRegExp(user.whatsapp)}(?!\\d)`, 'g'), '[telepon]');
  if (full) out = out.replace(new RegExp(`(?<!\\p{L})${full}(?!\\p{L})`, 'giu'), '[nama]');
  return out;
}

/** Info tersemat dari mata kuliah asal tugas kelas. */
async function pinnedInfo(task: Task): Promise<string[]> {
  if (!task.assignmentId) return [];
  const rows = await getDb()
    .select({ title: coursePosts.title, body: coursePosts.body })
    .from(coursePosts)
    .innerJoin(assignments, eq(assignments.courseId, coursePosts.courseId))
    .where(
      and(eq(assignments.id, task.assignmentId), eq(coursePosts.pinned, true), eq(coursePosts.kind, 'info')),
    )
    .orderBy(desc(coursePosts.createdAt))
    .limit(MAX_PINNED);
  return rows.map((r) => clip(`${line(r.title)}: ${cleanContext(r.body)}`, MAX_PINNED_CHARS));
}

/** Blok dokumen: tiap berkas diberi nama, seluruhnya dipotong sampai `budget` karakter. */
export function documentBlock(docs: DocumentText[], budget: number): string[] {
  if (!docs.length) return [];
  const out = ['<dokumen_tugas>', 'Isi dokumen yang dilampirkan (bisa terpotong):'];
  let left = budget;
  for (const d of docs) {
    if (left <= 0) break;
    const text = cleanContext(d.text).trim();
    const part = text.length > left ? `${text.slice(0, left)}\n[dokumen terpotong]` : text;
    out.push(`[${line(d.fileName)}]`, part);
    left -= text.length;
  }
  out.push('</dokumen_tugas>');
  return out;
}

export async function buildContext(user: User, task: Task | null, now = new Date()): Promise<string> {
  const tz = user.timezone;
  const [schedule, active, pinned, docs, guide] = await Promise.all([
    listSchedule(user.id),
    listTasks(user.id, { status: 'active' }, tz, now),
    task ? pinnedInfo(task) : [],
    task ? documentTexts(task) : [],
    task ? publishedGuideBody(task) : null,
  ]);
  const courses = [...new Set(schedule.map((s) => line(s.course)))].slice(0, MAX_COURSES);
  const zone = { 'Asia/Jakarta': ' WIB', 'Asia/Makassar': ' WITA', 'Asia/Jayapura': ' WIT' }[tz] ?? '';
  const lines = [
    `Hari ini: ${formatDateShort(now, tz)} ${zonedParts(now, tz).year}, ${localTimeString(now, tz).replace(':', '.')}${zone}`,
    `Mata kuliah dari jadwal: ${courses.join('; ') || '(belum ada)'}`,
    'Tugas aktif (judul | mata kuliah | deadline | status):',
    ...(active.length
      ? active
          .slice(0, MAX_TASKS)
          .map((t) =>
            [line(t.title), line(t.course), formatDueShort(t.dueAt, tz), STATUS[t.status]].join(' | '),
          )
      : ['(tidak ada)']),
  ];
  if (task) {
    lines.push(
      '',
      'Tugas yang ditanyakan:',
      `Judul: ${line(task.title)}`,
      `Mata kuliah: ${line(task.course)}`,
      `Deadline: ${formatDueShort(task.dueAt, tz)}`,
      `Instruksi: ${clip(cleanContext(task.description ?? '(tidak ada)'), MAX_DESCRIPTION)}`,
      ...pinned.map((p) => `Info tersemat PJ: ${p}`),
      ...documentBlock(docs, guide ? MAX_DOC_CHARS_WITH_GUIDE : MAX_DOC_CHARS),
      ...(guide ? ['<panduan_tugas>', clip(cleanContext(guide), MAX_GUIDE_CHARS), '</panduan_tugas>'] : []),
    );
  }
  return `<konteks_mahasiswa>\n${redactIdentity(user, lines.join('\n'))}\n</konteks_mahasiswa>`;
}
