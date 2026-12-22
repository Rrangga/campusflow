import { and, asc, eq, gte, inArray, lt } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import {
  classCourseMeetings,
  classCourses,
  classes,
  classMembers,
  courseCalendarOverrides,
  courseExams,
  coursePjs,
  courseSelect,
  tasks,
  type CourseCalendarOverride,
} from '../../db/schema.js';
import {
  addDays,
  daysInMonth,
  isoWeekday,
  localDateString,
  localTimeString,
  startOfLocalDate,
} from '../../lib/time.js';
import { listAgendas } from '../agenda/service.js';
import { isClassAdmin } from '../classes/access.js';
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
  /** Prediksi nomor pertemuan (mis. 15 dari 16) dan apakah user bisa mengubah jadwal tanggal ini. */
  meetingNumber?: number | null;
  totalMeetings?: number | null;
  note?: string | null;
  canManage?: boolean;
  overrideId?: string | null;
  overrideKind?: CourseCalendarOverride['kind'];
}

const TYPE_ORDER: Record<CalendarEventType, number> = {
  class: 0,
  exam: 1,
  presentation: 2,
  other: 3,
  deadline: 4,
};

const EXAM_PREFIX: Record<string, string> = { uts: 'UTS', uas: 'UAS', quiz: 'Quiz' };

export interface CoursePrediction {
  /** Peta tanggal (YYYY-MM-DD, >= today) ke nomor pertemuan yang diprediksi (<= totalMeetings). */
  futureMeetings: Map<string, number>;
  /** Prediksi tanggal pertemuan terakhir (`totalMeetings`), atau null bila sudah selesai / tanpa jadwal. */
  predictedLastDate: string | null;
}

/**
 * Prediksi tanggal pertemuan yang masih tersisa mulai `today` berdasarkan checkpoint (`currentMeeting`)
 * dan `totalMeetings`, menghormati `semesterEndDate` dan tanggal libur (`holiday`) yang menggeser pertemuan.
 *
 * `checkpointOn` = tanggal checkpoint terakhir disetel (ADR-039). Pertemuan sesudahnya sampai kemarin
 * ikut dihitung, sehingga nomor pertemuan tidak mundur bila kosma lupa menekan "+1". `null` = perilaku lama.
 */
export function predictCourseMeetings(params: {
  daysOfWeek: number[];
  currentMeeting: number;
  checkpointOn?: string | null;
  totalMeetings: number;
  semesterEndDate: string | null;
  overrides: Map<string, Pick<CourseCalendarOverride, 'kind' | 'meetingNumber'>>;
  today: string;
}): CoursePrediction {
  const { daysOfWeek, checkpointOn, totalMeetings, semesterEndDate, overrides, today } = params;
  const futureMeetings = new Map<string, number>();
  const daySet = new Set(daysOfWeek);
  if (daySet.size === 0) return { futureMeetings, predictedLastDate: null };
  /** Hari berlangsungnya pertemuan: jadwal rutin atau ujian/pengganti, kecuali yang diliburkan. */
  const isMeetingDay = (d: string) => {
    const ov = overrides.get(d);
    if (ov?.kind === 'holiday') return false;
    return daySet.has(isoWeekday(d)) || ov !== undefined;
  };
  let currentMeeting = params.currentMeeting;
  if (checkpointOn && checkpointOn < today) {
    for (let d = addDays(checkpointOn, 1); d < today && currentMeeting < totalMeetings; d = addDays(d, 1)) {
      if (semesterEndDate && d > semesterEndDate) break;
      if (isMeetingDay(d)) currentMeeting++;
    }
  }
  const remaining = Math.max(0, totalMeetings - currentMeeting);
  if (remaining === 0) return { futureMeetings, predictedLastDate: null };
  let assigned = 0;
  let lastDate: string | null = null;
  const limit = addDays(today, 365);
  for (let d = today; d <= limit && assigned < remaining; d = addDays(d, 1)) {
    if (semesterEndDate && d > semesterEndDate) break;
    if (!isMeetingDay(d)) continue;
    const ov = overrides.get(d);
    assigned++;
    const num = ov?.meetingNumber ?? currentMeeting + assigned;
    futureMeetings.set(d, num);
    lastDate = d;
  }
  return { futureMeetings, predictedLastDate: lastDate };
}

/** Semua event dalam satu bulan (timezone user): deadline, jadwal pribadi, jadwal kelas terprediksi + overrides, ujian PJ, dan agenda. */
export async function monthEvents(
  userId: string,
  tz: string,
  month: string,
  now = new Date(),
): Promise<{ month: string; events: CalendarEvent[] }> {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const first = `${month}-01`;
  const last = `${month}-${String(daysInMonth(y, m)).padStart(2, '0')}`;
  const from = startOfLocalDate(first, tz);
  const to = startOfLocalDate(addDays(last, 1), tz);
  const todayStr = localDateString(now, tz);

  const [taskRows, scheduleRows, agendaRows, memberships] = await Promise.all([
    getDb()
      .select()
      .from(tasks)
      .where(and(eq(tasks.userId, userId), gte(tasks.dueAt, from), lt(tasks.dueAt, to)))
      .orderBy(asc(tasks.dueAt)),
    listSchedule(userId),
    listAgendas(userId, first, last),
    getDb()
      .select({
        classId: classes.id,
        role: classMembers.role,
        semesterEndDate: classes.semesterEndDate,
        totalMeetings: classes.totalMeetings,
        currentMeeting: classes.currentMeeting,
        currentMeetingOn: classes.currentMeetingOn,
      })
      .from(classMembers)
      .innerJoin(classes, eq(classes.id, classMembers.classId))
      .where(and(eq(classMembers.userId, userId), eq(classMembers.status, 'active'))),
  ]);

  const events: CalendarEvent[] = [];

  // 1. Deadline tugas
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

  // 2. Jadwal pribadi (tetap berulang mingguan tanpa batas semester)
  const personalByDay = new Map<number, typeof scheduleRows>();
  for (const c of scheduleRows.filter((s) => s.source === 'personal')) {
    personalByDay.set(c.dayOfWeek, [...(personalByDay.get(c.dayOfWeek) ?? []), c]);
  }
  for (let d = first; d <= last; d = addDays(d, 1)) {
    for (const c of personalByDay.get(isoWeekday(d)) ?? []) {
      events.push({
        date: d,
        time: c.startTime,
        endTime: c.endTime,
        title: c.course,
        type: 'class',
        refId: c.id,
        color: c.color,
        room: c.room,
        classId: null,
        courseId: null,
      });
    }
  }

  // 3. Jadwal kelas terprediksi + overrides PJ + ujian dari course_exams
  if (memberships.length) {
    const classIds = memberships.map((x) => x.classId);
    const classMeta = new Map(memberships.map((x) => [x.classId, x]));
    const [courses, meetings, pjs] = await Promise.all([
      getDb()
        .select(courseSelect)
        .from(classCourses)
        .where(and(inArray(classCourses.classId, classIds), eq(classCourses.archived, false))),
      getDb()
        .select({ meeting: classCourseMeetings, courseId: classCourses.id })
        .from(classCourseMeetings)
        .innerJoin(classCourses, eq(classCourses.id, classCourseMeetings.courseId))
        .where(and(inArray(classCourses.classId, classIds), eq(classCourses.archived, false))),
      getDb().select({ courseId: coursePjs.courseId }).from(coursePjs).where(eq(coursePjs.userId, userId)),
    ]);
    const courseIds = courses.map((c) => c.id);
    const pjSet = new Set(pjs.map((p) => p.courseId));
    const [overrideRows, examRows] = courseIds.length
      ? await Promise.all([
          getDb()
            .select()
            .from(courseCalendarOverrides)
            .where(inArray(courseCalendarOverrides.courseId, courseIds)),
          getDb()
            .select()
            .from(courseExams)
            .where(
              and(
                inArray(courseExams.courseId, courseIds),
                gte(courseExams.examAt, from),
                lt(courseExams.examAt, to),
              ),
            ),
        ])
      : [[], []];

    const meetingsByCourse = new Map<string, Array<typeof classCourseMeetings.$inferSelect>>();
    for (const row of meetings) {
      const list = meetingsByCourse.get(row.courseId) ?? [];
      list.push(row.meeting);
      meetingsByCourse.set(row.courseId, list);
    }
    const overridesByCourse = new Map<string, Map<string, CourseCalendarOverride>>();
    for (const ov of overrideRows) {
      const map = overridesByCourse.get(ov.courseId) ?? new Map<string, CourseCalendarOverride>();
      map.set(ov.date, ov);
      overridesByCourse.set(ov.courseId, map);
    }

    const examOverrideDates = new Set<string>();

    for (const course of courses) {
      const meta = classMeta.get(course.classId);
      if (!meta) continue;
      const canManage = isClassAdmin(meta.role) || pjSet.has(course.id);
      const courseMeetings = meetingsByCourse.get(course.id) ?? [];
      const ovMap = overridesByCourse.get(course.id) ?? new Map<string, CourseCalendarOverride>();
      const pred = predictCourseMeetings({
        daysOfWeek: courseMeetings.map((x) => x.dayOfWeek),
        currentMeeting: meta.currentMeeting,
        checkpointOn: meta.currentMeetingOn,
        totalMeetings: meta.totalMeetings,
        semesterEndDate: meta.semesterEndDate,
        overrides: ovMap,
        today: todayStr,
      });

      const byDow = new Map<number, Array<typeof classCourseMeetings.$inferSelect>>();
      for (const cm of courseMeetings) {
        byDow.set(cm.dayOfWeek, [...(byDow.get(cm.dayOfWeek) ?? []), cm]);
      }

      for (let d = first; d <= last; d = addDays(d, 1)) {
        const ov = ovMap.get(d);
        const daySlots = byDow.get(isoWeekday(d)) ?? [];
        const firstSlot = daySlots[0];

        if (ov) {
          if (ov.kind === 'holiday') {
            events.push({
              date: d,
              time: firstSlot ? firstSlot.startTime.slice(0, 5) : null,
              endTime: firstSlot ? firstSlot.endTime.slice(0, 5) : undefined,
              title: `${course.name} · Libur`,
              type: 'class',
              refId: ov.id,
              status: 'holiday',
              color: course.color,
              room: ov.note || 'Libur',
              classId: course.classId,
              courseId: course.id,
              note: ov.note,
              canManage,
              overrideId: ov.id,
              overrideKind: ov.kind,
            });
            continue;
          }
          if (ov.kind === 'uts' || ov.kind === 'uas' || ov.kind === 'quiz') {
            examOverrideDates.add(`${course.id}:${d}`);
            const num = ov.meetingNumber ?? pred.futureMeetings.get(d) ?? null;
            events.push({
              date: d,
              time: firstSlot ? firstSlot.startTime.slice(0, 5) : null,
              endTime: firstSlot ? firstSlot.endTime.slice(0, 5) : undefined,
              title: `${EXAM_PREFIX[ov.kind]} · ${course.name}`,
              type: 'exam',
              refId: ov.id,
              course: num ? `Pertemuan ${num}/${meta.totalMeetings}` : undefined,
              color: course.color,
              room: ov.note ?? firstSlot?.room ?? null,
              classId: course.classId,
              courseId: course.id,
              meetingNumber: num,
              totalMeetings: meta.totalMeetings,
              note: ov.note,
              canManage,
              overrideId: ov.id,
              overrideKind: ov.kind,
            });
            continue;
          }
          if (ov.kind === 'reschedule') {
            const num = ov.meetingNumber ?? pred.futureMeetings.get(d) ?? null;
            events.push({
              date: d,
              time: firstSlot ? firstSlot.startTime.slice(0, 5) : null,
              endTime: firstSlot ? firstSlot.endTime.slice(0, 5) : undefined,
              title: `${course.name} (Pengganti)`,
              type: 'class',
              refId: ov.id,
              status: 'reschedule',
              color: course.color,
              room: ov.note ?? firstSlot?.room ?? null,
              classId: course.classId,
              courseId: course.id,
              meetingNumber: num,
              totalMeetings: meta.totalMeetings,
              note: ov.note,
              canManage,
              overrideId: ov.id,
              overrideKind: ov.kind,
            });
            continue;
          }
        }

        if (!daySlots.length) continue;
        if (meta.semesterEndDate && d > meta.semesterEndDate) continue;
        // Mulai hari ini ke depan: hanya tampilkan jika masih dalam sisa pertemuan terprediksi.
        if (d >= todayStr && !pred.futureMeetings.has(d)) continue;
        const num = pred.futureMeetings.get(d) ?? null;
        for (const slot of daySlots) {
          events.push({
            date: d,
            time: slot.startTime.slice(0, 5),
            endTime: slot.endTime.slice(0, 5),
            title: course.name,
            type: 'class',
            refId: slot.id,
            color: course.color,
            room: slot.room,
            classId: course.classId,
            courseId: course.id,
            meetingNumber: num,
            totalMeetings: meta.totalMeetings,
            canManage,
          });
        }
      }
    }

    // Ujian dari course_exams yang memiliki tanggal di bulan ini (jika belum ada override ujian pada tanggal itu).
    const courseById = new Map(courses.map((c) => [c.id, c]));
    for (const ex of examRows) {
      if (!ex.examAt) continue;
      const d = localDateString(ex.examAt, tz);
      if (examOverrideDates.has(`${ex.courseId}:${d}`)) continue;
      const c = courseById.get(ex.courseId);
      if (!c) continue;
      const meta = classMeta.get(c.classId);
      const canManage = meta ? isClassAdmin(meta.role) || pjSet.has(c.id) : false;
      events.push({
        date: d,
        time: localTimeString(ex.examAt, tz),
        title: `${EXAM_PREFIX[ex.kind]} · ${ex.title}`,
        type: 'exam',
        refId: ex.id,
        course: [c.name, ex.meetingNumber ? `P${ex.meetingNumber}` : null].filter(Boolean).join(' · '),
        color: c.color,
        room: ex.location,
        classId: c.classId,
        courseId: c.id,
        meetingNumber: ex.meetingNumber,
        totalMeetings: meta?.totalMeetings ?? null,
        canManage,
      });
    }
  }

  // 4. Agenda pribadi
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
