import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { getDb, type Tx } from '../../db/client.js';
import {
  assignments,
  classCourseMeetings,
  classCourses,
  classMembers,
  coursePjs,
  courseSelect,
  tasks,
  users,
  type ClassCourse,
} from '../../db/schema.js';
import { AppError, validationError } from '../../lib/errors.js';
import { deleteAssignments } from '../assignments/service.js';
import type { CourseSettingsInput, CreateCourseInput, UpdateCourseInput } from './schemas.js';

const MAX_COURSES = 40;

export interface CourseWeights {
  uts: number;
  uas: number;
  individual: number;
  group: number;
}

export interface CourseView {
  id: string;
  name: string;
  code: string | null;
  lecturer: string | null;
  color: string;
  archived: boolean;
  mode: ClassCourse['mode'];
  meetUrl: string | null;
  maxAbsences: number;
  syllabus: { fileName: string; updatedAt: string } | null;
  weights: CourseWeights | null;
  meetings: Array<{ dayOfWeek: number; startTime: string; endTime: string; room: string | null }>;
  pjs: Array<{ id: string; name: string; whatsapp: string | null; avatarUrl: string | null }>;
  /** Pemanggil adalah PJ mata kuliah ini. */
  isPj: boolean;
}

/** Validasi 4 komponen bobot nilai: boleh semuanya kosong, atau semuanya terisi dengan total tepat 100%. */
function validateWeights(
  current: Pick<ClassCourse, 'weightUts' | 'weightUas' | 'weightIndividual' | 'weightGroup'>,
  patch: Partial<Pick<ClassCourse, 'weightUts' | 'weightUas' | 'weightIndividual' | 'weightGroup'>>,
): void {
  const touched =
    patch.weightUts !== undefined ||
    patch.weightUas !== undefined ||
    patch.weightIndividual !== undefined ||
    patch.weightGroup !== undefined;
  if (!touched) return;
  const vals = [
    patch.weightUts !== undefined ? patch.weightUts : current.weightUts,
    patch.weightUas !== undefined ? patch.weightUas : current.weightUas,
    patch.weightIndividual !== undefined ? patch.weightIndividual : current.weightIndividual,
    patch.weightGroup !== undefined ? patch.weightGroup : current.weightGroup,
  ];
  if (vals.every((v) => v === null)) return;
  if (vals.some((v) => v === null))
    throw validationError(
      { weights: 'Isi keempat komponen bobot nilai (UTS, UAS, Tugas Mandiri, Tugas Kelompok)' },
      'Bobot nilai belum lengkap.',
    );
  const sum = (vals as number[]).reduce((a, b) => a + b, 0);
  if (sum !== 100)
    throw validationError(
      { weights: `Total bobot penilaian harus tepat 100% (saat ini ${sum}%)` },
      `Total bobot penilaian harus 100%, bukan ${sum}%.`,
    );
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
      .select({
        courseId: coursePjs.courseId,
        id: users.id,
        name: users.name,
        whatsapp: users.whatsapp,
        avatarUpdatedAt: users.avatarUpdatedAt,
      })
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
    mode: c.mode,
    meetUrl: c.meetUrl,
    maxAbsences: c.maxAbsences,
    syllabus:
      c.syllabusFileName && c.syllabusUpdatedAt
        ? { fileName: c.syllabusFileName, updatedAt: c.syllabusUpdatedAt.toISOString() }
        : null,
    weights:
      c.weightUts !== null && c.weightUas !== null && c.weightIndividual !== null && c.weightGroup !== null
        ? {
            uts: c.weightUts,
            uas: c.weightUas,
            individual: c.weightIndividual,
            group: c.weightGroup,
          }
        : null,
    meetings: meetings
      .filter((m) => m.courseId === c.id)
      .map(({ dayOfWeek, startTime, endTime, room }) => ({
        dayOfWeek,
        startTime: startTime.slice(0, 5),
        endTime: endTime.slice(0, 5),
        room,
      })),
    pjs: pjs
      .filter((p) => p.courseId === c.id)
      .map(({ id, name, whatsapp, avatarUpdatedAt }) => ({
        id,
        name,
        whatsapp,
        avatarUrl: avatarUpdatedAt ? `/api/users/${id}/avatar?v=${avatarUpdatedAt.getTime()}` : null,
      })),
    isPj: pjs.some((p) => p.courseId === c.id && p.id === userId),
  }));
}

export async function listCourses(classId: string, userId: string): Promise<CourseView[]> {
  const rows = await getDb()
    .select(courseSelect)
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
  validateWeights({ weightUts: null, weightUas: null, weightIndividual: null, weightGroup: null }, input);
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
      .returning(courseSelect);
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
  validateWeights(course, patch);
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  return getDb().transaction(async (tx) => {
    if (meetings) await replaceMeetings(tx, course.id, meetings);
    const [row] = await tx
      .update(classCourses)
      .set({ ...set, updatedAt: sql`now()` })
      .where(eq(classCourses.id, course.id))
      .returning(courseSelect);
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

export async function updateCourseSettings(
  course: ClassCourse,
  patch: CourseSettingsInput,
): Promise<ClassCourse> {
  validateWeights(course, patch);
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (!Object.keys(set).length) return course;
  const [row] = await getDb()
    .update(classCourses)
    .set({ ...set, updatedAt: sql`now()` })
    .where(eq(classCourses.id, course.id))
    .returning(courseSelect);
  return row ?? course;
}

export async function setSyllabus(
  course: ClassCourse,
  fileName: string,
  content: Buffer,
): Promise<ClassCourse> {
  const [row] = await getDb()
    .update(classCourses)
    .set({ syllabusFileName: fileName, syllabusContent: content, syllabusUpdatedAt: new Date() })
    .where(eq(classCourses.id, course.id))
    .returning(courseSelect);
  return row ?? course;
}

export async function clearSyllabus(course: ClassCourse): Promise<void> {
  await getDb()
    .update(classCourses)
    .set({ syllabusFileName: null, syllabusContent: null, syllabusUpdatedAt: null })
    .where(eq(classCourses.id, course.id));
}

export async function getSyllabus(courseId: string): Promise<{ fileName: string; content: Buffer } | null> {
  const [row] = await getDb()
    .select({ fileName: classCourses.syllabusFileName, content: classCourses.syllabusContent })
    .from(classCourses)
    .where(eq(classCourses.id, courseId))
    .limit(1);
  return row?.fileName && row.content ? { fileName: row.fileName, content: row.content } : null;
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
