import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { getDb, type Tx } from '../../db/client.js';
import {
  assignments,
  classCourseMeetings,
  classCourses,
  classMembers,
  coursePjs,
  tasks,
  users,
  type ClassCourse,
} from '../../db/schema.js';
import { AppError, validationError } from '../../lib/errors.js';
import { deleteAssignments } from '../assignments/service.js';
import type { CreateCourseInput, UpdateCourseInput } from './schemas.js';

const MAX_COURSES = 40;

export interface CourseView {
  id: string;
  name: string;
  code: string | null;
  lecturer: string | null;
  color: string;
  archived: boolean;
  meetings: Array<{ dayOfWeek: number; startTime: string; endTime: string; room: string | null }>;
  pjs: Array<{ id: string; name: string }>;
  /** Pemanggil adalah PJ mata kuliah ini. */
  isPj: boolean;
}

/** Lengkapi mata kuliah dengan pertemuan dan PJ (dua query untuk seluruh daftar). */
async function toViews(courses: ClassCourse[], userId: string): Promise<CourseView[]> {
  const ids = courses.map((c) => c.id);
  if (!ids.length) return [];
  const [meetings, pjs] = await Promise.all([
    getDb()
      .select()
      .from(classCourseMeetings)
      .where(inArray(classCourseMeetings.courseId, ids))
      .orderBy(asc(classCourseMeetings.dayOfWeek), asc(classCourseMeetings.startTime)),
    getDb()
      .select({ courseId: coursePjs.courseId, id: users.id, name: users.name })
      .from(coursePjs)
      .innerJoin(users, eq(users.id, coursePjs.userId))
      .where(inArray(coursePjs.courseId, ids))
      .orderBy(asc(users.name)),
  ]);
  return courses.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code,
    lecturer: c.lecturer,
    color: c.color,
    archived: c.archived,
    meetings: meetings
      .filter((m) => m.courseId === c.id)
      .map(({ dayOfWeek, startTime, endTime, room }) => ({
        dayOfWeek,
        startTime: startTime.slice(0, 5),
        endTime: endTime.slice(0, 5),
        room,
      })),
    pjs: pjs.filter((p) => p.courseId === c.id).map(({ id, name }) => ({ id, name })),
    isPj: pjs.some((p) => p.courseId === c.id && p.id === userId),
  }));
}

export async function listCourses(classId: string, userId: string): Promise<CourseView[]> {
  const rows = await getDb()
    .select()
    .from(classCourses)
    .where(eq(classCourses.classId, classId))
    .orderBy(asc(classCourses.archived), asc(classCourses.name), asc(classCourses.id));
  return toViews(rows, userId);
}

export async function courseView(course: ClassCourse, userId: string): Promise<CourseView> {
  return (await toViews([course], userId))[0] as CourseView;
}

async function replaceMeetings(
  tx: Tx,
  courseId: string,
  meetings: CreateCourseInput['meetings'],
): Promise<void> {
  await tx.delete(classCourseMeetings).where(eq(classCourseMeetings.courseId, courseId));
  if (meetings.length) await tx.insert(classCourseMeetings).values(meetings.map((m) => ({ ...m, courseId })));
}

export async function createCourse(
  classId: string,
  { meetings, ...input }: CreateCourseInput,
): Promise<ClassCourse> {
  return getDb().transaction(async (tx) => {
    const [existing] = await tx
      .select({ n: count() })
      .from(classCourses)
      .where(eq(classCourses.classId, classId));
    if ((existing?.n ?? 0) >= MAX_COURSES)
      throw new AppError(409, 'COURSE_LIMIT', `Maksimal ${MAX_COURSES} mata kuliah per kelas.`);
    const [course] = await tx
      .insert(classCourses)
      .values({ ...input, classId })
      .returning();
    if (!course) throw new Error('gagal membuat mata kuliah');
    await replaceMeetings(tx, course.id, meetings);
    return course;
  });
}

/** `meetings` yang dikirim menggantikan seluruh jadwal; nama baru ikut disalin ke tugas turunan. */
export async function updateCourse(
  course: ClassCourse,
  { meetings, ...patch }: UpdateCourseInput,
): Promise<ClassCourse> {
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  return getDb().transaction(async (tx) => {
    if (meetings) await replaceMeetings(tx, course.id, meetings);
    const [row] = await tx
      .update(classCourses)
      .set({ ...set, updatedAt: sql`now()` })
      .where(eq(classCourses.id, course.id))
      .returning();
    if (row && row.name !== course.name) {
      const ofCourse = eq(assignments.courseId, course.id);
      await tx.update(assignments).set({ course: row.name }).where(ofCourse);
      await tx
        .update(tasks)
        .set({ course: row.name })
        .where(
          inArray(tasks.assignmentId, tx.select({ id: assignments.id }).from(assignments).where(ofCourse)),
        );
    }
    return row ?? course;
  });
}

/** Hapus mata kuliah beserta posting, kehadiran, dan tugas turunannya. */
export async function deleteCourse(courseId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    await deleteAssignments(tx, eq(assignments.courseId, courseId));
    await tx.delete(classCourses).where(eq(classCourses.id, courseId));
  });
}

/** Ganti daftar PJ; semuanya harus anggota aktif kelas itu. */
export async function setPjs(course: ClassCourse, userIds: string[]): Promise<void> {
  await getDb().transaction(async (tx) => {
    if (userIds.length) {
      const active = await tx
        .select({ id: classMembers.userId })
        .from(classMembers)
        .where(
          and(
            eq(classMembers.classId, course.classId),
            eq(classMembers.status, 'active'),
            inArray(classMembers.userId, userIds),
          ),
        )
        .for('share');
      if (active.length !== userIds.length)
        throw validationError({ userIds: 'PJ harus anggota aktif kelas ini' });
    }
    await tx.delete(coursePjs).where(eq(coursePjs.courseId, course.id));
    if (userIds.length)
      await tx.insert(coursePjs).values(userIds.map((userId) => ({ courseId: course.id, userId })));
  });
}
