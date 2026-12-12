import { and, asc, eq, gte, lt } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { tasks } from '../../db/schema.js';
import {
  addDays,
  daysInMonth,
  isoWeekday,
  localDateString,
  localTimeString,
  startOfLocalDate,
} from '../../lib/time.js';
import { listAgendas } from '../agenda/service.js';
import { listSchedule } from '../schedule/service.js';

export const calendarQuery = z.object({
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Format bulan harus YYYY-MM')
    .optional(),
});

export type CalendarEventType = 'deadline' | 'class' | 'exam' | 'presentation' | 'other';

export interface CalendarEvent {
  date: string;
  time: string | null;
  endTime?: string;
  title: string;
  type: CalendarEventType;
  refId: string;
  /** Detail tambahan untuk tampilan */
  course?: string;
  status?: string;
  priority?: string;
  color?: string;
  room?: string | null;
  /** Terisi bila pertemuan berasal dari kelas yang diikuti. */
  classId?: string | null;
  courseId?: string | null;
}

const TYPE_ORDER: Record<CalendarEventType, number> = {
  class: 0,
  exam: 1,
  presentation: 2,
  other: 3,
  deadline: 4,
};

/** Semua event dalam satu bulan (timezone user): deadline, kelas (diekspansi mingguan), agenda. */
export async function monthEvents(
  userId: string,
  tz: string,
  month: string,
): Promise<{ month: string; events: CalendarEvent[] }> {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
  const from = startOfLocalDate(first, tz);
  const to = startOfLocalDate(addDays(last, 1), tz);

  const [taskRows, classRows, agendaRows] = await Promise.all([
    getDb()
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), gte(tasks.dueAt, from), lt(tasks.dueAt, to)))
      .orderBy(asc(tasks.dueAt)),
    listSchedule(userId),
    listAgendas(userId, first, last),
  ]);

  const events: CalendarEvent[] = [];
  for (const t of taskRows) {
    events.push({
      date: localDateString(t.dueAt, tz),
      time: localTimeString(t.dueAt, tz),
      title: t.title,
      type: 'deadline',
      refId: t.id,
      course: t.course,
      status: t.status,
      priority: t.priority,
    });
  }
  const byDay = new Map<number, typeof classRows>();
  for (const c of classRows) byDay.set(c.dayOfWeek, [...(byDay.get(c.dayOfWeek) ?? []), c]);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    for (const c of byDay.get(isoWeekday(d)) ?? []) {
      events.push({
        date: d,
        time: c.startTime,
        endTime: c.endTime,
        title: c.course,
        type: 'class',
        refId: c.id,
        color: c.color,
        room: c.room,
        classId: c.classId,
        courseId: c.courseId,
      });
    }
  }
  for (const a of agendaRows) {
    events.push({
      date: a.date,
      time: a.time ? a.time.slice(0, 5) : null,
      title: a.title,
      type: a.type,
      refId: a.id,
    });
  }
  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.time ?? '').localeCompare(b.time ?? '') ||
      TYPE_ORDER[a.type] - TYPE_ORDER[b.type],
  );
  return { month, events };
}
