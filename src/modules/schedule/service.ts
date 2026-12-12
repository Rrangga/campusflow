import { and, asc, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import {
  classCourseMeetings,
  classCourses,
  classes,
  classMembers,
  classSchedules,
  type ClassSchedule,
} from '../../db/schema.js';
import { notFound, validationError } from '../../lib/errors.js';
import { colorField, dayField, END_AFTER_START, optText, reqText, timeField } from '../../lib/fields.js';
import { localDateString, timeToMinutes, zonedParts } from '../../lib/time.js';

export const SCHEDULE_NOT_FOUND = 'Jadwal tidak ditemukan.';

const base = {
  course: reqText(80, 'Mata kuliah'),
  dayOfWeek: dayField,
  startTime: timeField('Jam mulai'),
  endTime: timeField('Jam selesai'),
  room: optText(60, 'Ruang'),
  lecturer: optText(100, 'Dosen'),
  className: optText(30, 'Kelas'),
  color: colorField.optional(),
};

export const createScheduleSchema = z
  .object(base)
  .refine(
    (v) => typeof v.startTime !== 'string' || typeof v.endTime !== 'string' || v.endTime > v.startTime,
    { path: ['endTime'], message: END_AFTER_START },
  );

export const updateScheduleSchema = z
  .object({
    course: base.course.optional(),
    dayOfWeek: base.dayOfWeek.optional(),
    startTime: base.startTime.optional(),
    endTime: base.endTime.optional(),
    room: base.room.optional(),
    lecturer: base.lecturer.optional(),
    className: base.className.optional(),
    color: base.color,
  })
  .strict();

export const listScheduleQuery = z.object({
  day: z.coerce.number().int().min(1, 'Hari harus 1–7').max(7, 'Hari harus 1–7').optional(),
});

export type CreateScheduleInput = z.output<typeof createScheduleSchema>;
export type UpdateScheduleInput = z.output<typeof updateScheduleSchema>;

export interface ScheduleDto {
  id: string;
  course: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  room: string | null;
  lecturer: string | null;
  className: string | null;
  color: string;
  /** 'class' = pertemuan dari kelas yang diikuti: digabung saat dibaca dan hanya bisa diubah kosma. */
  source: 'personal' | 'class';
  classId: string | null;
  courseId: string | null;
  createdAt: string;
  updatedAt: string;
}

export function toScheduleDto(s: ClassSchedule): ScheduleDto {
  return {
    id: s.id,
    course: s.course,
    dayOfWeek: s.dayOfWeek,
    startTime: s.startTime.slice(0, 5),
    endTime: s.endTime.slice(0, 5),
    room: s.room,
    lecturer: s.lecturer,
    className: s.className,
    color: s.color,
    source: 'personal',
    classId: null,
    courseId: null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

const ORDER = [asc(classSchedules.dayOfWeek), asc(classSchedules.startTime), asc(classSchedules.createdAt)];

/** Pertemuan mata kuliah dari semua kelas yang diikuti user (anggota aktif). */
async function classMeetings(userId: string, day?: number): Promise<ScheduleDto[]> {
  const rows = await getDb()
    .select({ meeting: classCourseMeetings, course: classCourses, className: classes.name })
    .from(classCourseMeetings)
    .innerJoin(classCourses, eq(classCourses.id, classCourseMeetings.courseId))
    .innerJoin(classes, eq(classes.id, classCourses.classId))
    .innerJoin(classMembers, eq(classMembers.classId, classes.id))
    .where(
      and(
        eq(classMembers.userId, userId),
        eq(classMembers.status, 'active'),
        eq(classCourses.archived, false),
        day ? eq(classCourseMeetings.dayOfWeek, day) : undefined,
      ),
    );
  return rows.map(({ meeting, course, className }) => ({
    id: meeting.id,
    course: course.name,
    dayOfWeek: meeting.dayOfWeek,
    startTime: meeting.startTime.slice(0, 5),
    endTime: meeting.endTime.slice(0, 5),
    room: meeting.room,
    lecturer: course.lecturer,
    className,
    color: course.color,
    source: 'class',
    classId: course.classId,
    courseId: course.id,
    createdAt: course.createdAt.toISOString(),
    updatedAt: course.updatedAt.toISOString(),
  }));
}

/** Jadwal pribadi digabung dengan pertemuan kelas, urut hari lalu jam mulai. */
export async function listSchedule(userId: string, day?: number): Promise<ScheduleDto[]> {
  const conds: SQL[] = [eq(classSchedules.userId, userId)];
  if (day) conds.push(eq(classSchedules.dayOfWeek, day));
  const [own, shared] = await Promise.all([
    getDb()
      .select()
      .from(classSchedules)
      .where(and(...conds))
      .orderBy(...ORDER),
    classMeetings(userId, day),
  ]);
  return [...own.map(toScheduleDto), ...shared].sort(
    (a, b) =>
      a.dayOfWeek - b.dayOfWeek ||
      a.startTime.localeCompare(b.startTime) ||
      a.course.localeCompare(b.course, 'id'),
  );
}

export async function getSchedule(userId: string, id: string): Promise<ClassSchedule> {
  const [row] = await getDb()
    .select()
    .from(classSchedules)
    .where(and(eq(classSchedules.id, id), eq(classSchedules.userId, userId)))
    .limit(1);
  if (!row) throw notFound(SCHEDULE_NOT_FOUND);
  return row;
}

export async function createSchedule(userId: string, input: CreateScheduleInput): Promise<ClassSchedule> {
  const [row] = await getDb()
    .insert(classSchedules)
    .values({ ...input, userId })
    .returning();
  return row as ClassSchedule;
}

export async function updateSchedule(
  userId: string,
  id: string,
  input: UpdateScheduleInput,
): Promise<ClassSchedule> {
  const prev = await getSchedule(userId, id);
  const patch = Object.fromEntries(
    Object.entries(input).filter(([, v]) => v !== undefined),
  ) as Partial<ClassSchedule>;
  const start = patch.startTime ?? prev.startTime.slice(0, 5);
  const end = patch.endTime ?? prev.endTime.slice(0, 5);
  if (end <= start) throw validationError({ endTime: END_AFTER_START });
  if (!Object.keys(patch).length) return prev;
  const [row] = await getDb()
    .update(classSchedules)
    .set(patch)
    .where(and(eq(classSchedules.id, id), eq(classSchedules.userId, userId)))
    .returning();
  if (!row) throw notFound(SCHEDULE_NOT_FOUND);
  return row;
}

export async function deleteSchedule(userId: string, id: string): Promise<void> {
  const res = await getDb()
    .delete(classSchedules)
    .where(and(eq(classSchedules.id, id), eq(classSchedules.userId, userId)))
    .returning({ id: classSchedules.id });
  if (!res.length) throw notFound(SCHEDULE_NOT_FOUND);
}

export type ClassState = 'done' | 'ongoing' | 'next' | 'later';

/** Jadwal hari ini (timezone user) dengan state done/ongoing/next/later. */
export async function todaySchedule(
  userId: string,
  tz: string,
  now = new Date(),
): Promise<{ date: string; dayOfWeek: number; classes: Array<ScheduleDto & { state: ClassState }> }> {
  const p = zonedParts(now, tz);
  const nowMin = p.hour * 60 + p.minute;
  const rows = await listSchedule(userId, p.weekday);
  let nextAssigned = false;
  const classes = rows.map((r) => {
    const start = timeToMinutes(r.startTime);
    const end = timeToMinutes(r.endTime);
    let state: ClassState;
    if (end <= nowMin) state = 'done';
    else if (start <= nowMin) state = 'ongoing';
    else if (!nextAssigned) {
      state = 'next';
      nextAssigned = true;
    } else state = 'later';
    return { ...r, state };
  });
  return { date: localDateString(now, tz), dayOfWeek: p.weekday, classes };
}
