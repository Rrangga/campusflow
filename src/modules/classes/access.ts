import { and, eq } from 'drizzle-orm';
import { getDb, type DbLike } from '../../db/client.js';
import {
  classCourses,
  classes,
  classMembers,
  classSelect,
  coursePjs,
  courseSelect,
  type Class,
  type ClassCourse,
  type ClassMember,
} from '../../db/schema.js';
import { AppError, notFound } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';

export const CLASS_NOT_FOUND = 'Kelas tidak ditemukan.';
export const COURSE_NOT_FOUND = 'Mata kuliah tidak ditemukan.';

export interface ClassAccess {
  cls: Class;
  role: ClassMember['role'];
}

export interface CourseAccess extends ClassAccess {
  course: ClassCourse;
  isPj: boolean;
  /** PJ mata kuliah ini atau kosma. */
  canManage: boolean;
}

/** Anggota aktif, atau 404. Role di tabel `users` tidak memberi hak apa pun di kelas. */
export async function requireMember(
  userId: string,
  rawClassId: unknown,
  db: DbLike = getDb(),
): Promise<ClassAccess> {
  const classId = requireUuid(rawClassId, CLASS_NOT_FOUND);
  const [row] = await db
    .select({ cls: classSelect, role: classMembers.role })
    .from(classMembers)
    .innerJoin(classes, eq(classes.id, classMembers.classId))
    .where(
      and(
        eq(classMembers.classId, classId),
        eq(classMembers.userId, userId),
        eq(classMembers.status, 'active'),
      ),
    )
    .limit(1);
  if (!row) throw notFound(CLASS_NOT_FOUND);
  return row;
}

export const isClassAdmin = (role: ClassMember['role']): boolean => role === 'kosma' || role === 'wakosma';

/** Kosma atau wakosma kelas ini; anggota biasa → 403, bukan anggota → 404. */
export async function requireClassAdmin(userId: string, rawClassId: unknown): Promise<ClassAccess> {
  const access = await requireMember(userId, rawClassId);
  if (!isClassAdmin(access.role))
    throw new AppError(403, 'FORBIDDEN', 'Hanya kosma atau wakosma yang bisa melakukan ini.');
  return access;
}

/** Kosma kelas ini; selain kosma → 403, bukan anggota → 404. */
export async function requireKosma(userId: string, rawClassId: unknown): Promise<ClassAccess> {
  const access = await requireMember(userId, rawClassId);
  if (access.role !== 'kosma') throw new AppError(403, 'FORBIDDEN', 'Hanya kosma yang bisa melakukan ini.');
  return access;
}

export async function requireCourse(
  userId: string,
  rawClassId: unknown,
  rawCourseId: unknown,
): Promise<CourseAccess> {
  const access = await requireMember(userId, rawClassId);
  const courseId = requireUuid(rawCourseId, COURSE_NOT_FOUND);
  const [row] = await getDb()
    .select({ course: courseSelect, pj: coursePjs.userId })
    .from(classCourses)
    .leftJoin(coursePjs, and(eq(coursePjs.courseId, classCourses.id), eq(coursePjs.userId, userId)))
    .where(and(eq(classCourses.id, courseId), eq(classCourses.classId, access.cls.id)))
    .limit(1);
  if (!row) throw notFound(COURSE_NOT_FOUND);
  const isPj = row.pj !== null;
  return { ...access, course: row.course, isPj, canManage: isPj || isClassAdmin(access.role) };
}

/** PJ mata kuliah itu, kosma, atau wakosma; anggota lain → 403. */
export async function requireCourseManager(
  userId: string,
  rawClassId: unknown,
  rawCourseId: unknown,
): Promise<CourseAccess> {
  const access = await requireCourse(userId, rawClassId, rawCourseId);
  if (!access.canManage)
    throw new AppError(
      403,
      'FORBIDDEN',
      'Hanya PJ mata kuliah, kosma, atau wakosma yang bisa melakukan ini.',
    );
  return access;
}
