import { and, eq, gte, lt, ne } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { tasks, type Task, type User } from '../../db/schema.js';
import { PRIORITY_LABEL } from '../../lib/priority.js';
import {
  DAY_MS,
  HOUR_MS,
  addDays,
  dayName,
  formatDueShort,
  localDateString,
  startOfLocalDate,
  zonedParts,
} from '../../lib/time.js';
import { listInformation } from '../information/service.js';
import { listSchedule, toScheduleDto } from '../schedule/service.js';
import { TASK_ORDER, taskSummary } from '../tasks/service.js';
import { detectIntent, type Intent } from './intent.js';

export const assistantSchema = z.object({
  message: z
    .string({ error: 'Pesan wajib diisi' })
    .trim()
    .min(1, 'Pesan wajib diisi')
    .max(300, 'Pesan maksimal 300 karakter'),
});

/** Satu baris data terstruktur; frontend merender dengan textContent (tanpa HTML dari server). */
export interface ReplyItem {
  title: string;
  detail?: string;
  badge?: string;
  /** Hash route internal, mis. "#tasks?focus=<id>" */
  link?: string;
}

export interface AssistantReply {
  reply: { text: string; items?: ReplyItem[] };
  intent: Intent;
}

const MAX_ITEMS = 5;

/** "3 jam lagi", "2 hari lagi", "terlambat 1 hari". */
export function relativeDue(due: Date, now: Date): string {
  const diff = due.getTime() - now.getTime();
  const abs = Math.abs(diff);
  let span: string;
  if (abs < HOUR_MS) span = `${Math.max(1, Math.round(abs / 60_000))} menit`;
  else if (abs < DAY_MS) span = `${Math.floor(abs / HOUR_MS)} jam`;
  else span = `${Math.floor(abs / DAY_MS)} hari`;
  return diff >= 0 ? `${span} lagi` : `terlambat ${span}`;
}

function taskItem(t: Task, now: Date, tz: string): ReplyItem {
  return {
    title: t.title,
    detail: `${t.course} · ${formatDueShort(t.dueAt, tz)} · ${relativeDue(t.dueAt, now)}`,
    badge: `Prioritas ${PRIORITY_LABEL[t.priority]}`,
    link: `#tasks?focus=${t.id}`,
  };
}

async function activeTasks(userId: string, from?: Date, to?: Date): Promise<Task[]> {
  const conds = [eq(tasks.userId, userId), ne(tasks.status, 'done')];
  if (from) conds.push(gte(tasks.dueAt, from));
  if (to) conds.push(lt(tasks.dueAt, to));
  return getDb()
    .select()
    .from(tasks)
    .where(and(...conds))
    .orderBy(...TASK_ORDER)
    .limit(50);
}

const more = (n: number) => (n > MAX_ITEMS ? ` Menampilkan ${MAX_ITEMS} teratas.` : '');

function greetingWord(hour: number): string {
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

const HELP_ITEMS: ReplyItem[] = [
  { title: 'Apa deadline tugas terdekat saya?' },
  { title: 'Tugas apa saja minggu ini?' },
  { title: 'Ada tugas yang terlambat?' },
  { title: 'Apa jadwal kuliah hari ini?' },
  { title: 'Ada kelas besok?' },
  { title: 'Bagaimana progres tugas saya?' },
  { title: 'Ringkas pengumuman terbaru' },
];

async function scheduleFor(
  user: User,
  dateStr: string,
  label: 'hari ini' | 'besok',
): Promise<AssistantReply['reply']> {
  const day = zonedParts(startOfLocalDate(dateStr, user.timezone), user.timezone).weekday;
  const rows = (await listSchedule(user.id, day)).map(toScheduleDto);
  const dayLabel = `${label} (${dayName(day)})`;
  if (!rows.length) {
    return {
      text: `Tidak ada kelas ${dayLabel}. Jadwal kuliah bisa diatur di halaman Jadwal & Kalender.`,
    };
  }
  return {
    text: `Ada ${rows.length} kelas ${dayLabel}:`,
    items: rows.map((c) => ({
      title: c.course,
      detail: [`${c.startTime}–${c.endTime}`, c.room, c.className].filter(Boolean).join(' · '),
      badge: c.lecturer ?? undefined,
      link: '#schedule',
    })),
  };
}

/** Jawab pesan user berdasarkan intent dan data milik user sendiri. */
export async function answer(user: User, message: string, now = new Date()): Promise<AssistantReply> {
  const intent = detectIntent(message);
  const tz = user.timezone;
  const today = localDateString(now, tz);
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;

  switch (intent) {
    case 'next_deadline': {
      const list = await activeTasks(user.id, now);
      const overdue = (await activeTasks(user.id, undefined, now)).length;
      const note = overdue ? ` Ada juga ${overdue} tugas yang sudah lewat deadline.` : '';
      const first = list[0];
      if (!first) {
        return {
          intent,
          reply: { text: `Tidak ada tugas aktif dengan deadline mendatang.${note}` },
        };
      }
      return {
        intent,
        reply: {
          text: `Deadline terdekatmu: "${first.title}" (${first.course}), ${formatDueShort(first.dueAt, tz)} — ${relativeDue(first.dueAt, now)}.${note}`,
          items: list.slice(0, 3).map((t) => taskItem(t, now, tz)),
        },
      };
    }

    case 'tasks_this_week': {
      // Minggu ini = sekarang s.d. akhir hari Minggu (minggu ISO Senin–Minggu) di timezone user.
      const weekday = zonedParts(now, tz).weekday;
      const end = startOfLocalDate(addDays(today, 8 - weekday), tz);
      const list = await activeTasks(user.id, now, end);
      if (!list.length) {
        return { intent, reply: { text: 'Tidak ada tugas aktif yang deadline-nya minggu ini. 🎉' } };
      }
      return {
        intent,
        reply: {
          text: `Ada ${list.length} tugas aktif dengan deadline sampai hari Minggu ini.${more(list.length)}`,
          items: list.slice(0, MAX_ITEMS).map((t) => taskItem(t, now, tz)),
        },
      };
    }

    case 'overdue': {
      const list = await activeTasks(user.id, undefined, now);
      if (!list.length) {
        return { intent, reply: { text: 'Tidak ada tugas yang terlambat. Pertahankan! 👍' } };
      }
      return {
        intent,
        reply: {
          text: `Ada ${list.length} tugas yang sudah lewat deadline dan belum selesai.${more(list.length)}`,
          items: list.slice(0, MAX_ITEMS).map((t) => taskItem(t, now, tz)),
        },
      };
    }

    case 'schedule_today':
      return { intent, reply: await scheduleFor(user, today, 'hari ini') };

    case 'schedule_tomorrow':
      return { intent, reply: await scheduleFor(user, addDays(today, 1), 'besok') };

    case 'progress': {
      const s = await taskSummary(user.id, now);
      if (!s.total) {
        return { intent, reply: { text: 'Kamu belum mencatat tugas. Tambahkan tugas di halaman Tugas.' } };
      }
      const pct = s.weekly.total ? Math.round((s.weekly.completed / s.weekly.total) * 100) : null;
      return {
        intent,
        reply: {
          text:
            `Dalam 7 hari terakhir kamu menyelesaikan ${s.weekly.completed} dari ${s.weekly.total} tugas` +
            `${pct === null ? '' : ` (${pct}%)`}.`,
          items: [
            { title: 'Belum dikerjakan', detail: String(s.todo) },
            { title: 'Sedang dikerjakan', detail: String(s.doing) },
            { title: 'Selesai', detail: String(s.done) },
            { title: 'Terlambat', detail: String(s.overdue) },
          ],
        },
      };
    }

    case 'announcements': {
      const items = listInformation().slice(0, 3);
      return {
        intent,
        reply: {
          text: 'Ringkasan pengumuman terbaru (data contoh, bukan dari portal kampus):',
          items: items.map((n) => ({
            title: n.title,
            detail: n.summary,
            badge: n.category,
            link: '#information',
          })),
        },
      };
    }

    case 'greeting':
      return {
        intent,
        reply: {
          text: `${greetingWord(zonedParts(now, tz).hour)}, ${firstName}! Saya asisten berbasis aturan CampusFlow. Coba tanyakan salah satu ini:`,
          items: HELP_ITEMS,
        },
      };

    case 'help':
      return {
        intent,
        reply: {
          text: 'Saya asisten berbasis aturan yang membaca data tugas, jadwal, dan pengumuman contoh milikmu. Saya bisa menjawab pertanyaan seperti:',
          items: HELP_ITEMS,
        },
      };
  }
}
