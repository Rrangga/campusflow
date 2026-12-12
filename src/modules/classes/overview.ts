/** Ringkasan lintas kelas untuk kartu "Kelas saya" di Beranda. */
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { assignments, classCourses, classes, classMembers, coursePosts, type User } from '../../db/schema.js';
import { todaySchedule } from '../schedule/service.js';
import { attendanceOn, type AttendanceView } from './attendance.js';

const LATEST_POSTS = 4;

interface CourseRef {
  classId: string;
  className: string;
  courseId: string;
  courseName: string;
}

export interface ClassOverview {
  classCount: number;
  posts: Array<
    CourseRef & {
      id: string;
      kind: 'info' | 'assignment';
      title: string;
      createdAt: string;
      dueAt: string | null;
    }
  >;
  /** Mata kuliah yang bertemu hari ini beserta laporan kehadiran dosennya (null = belum ada). */
  today: Array<CourseRef & { report: Pick<AttendanceView, 'status' | 'verified' | 'confirmations'> | null }>;
}

export async function classOverview(user: User, now = new Date()): Promise<ClassOverview> {
  const activeMember = and(eq(classMembers.userId, user.id), eq(classMembers.status, 'active'));
  const [memberships, posts, { date, classes: meetings }] = await Promise.all([
    getDb().$count(classMembers, activeMember),
    getDb()
      .select({
        id: coursePosts.id,
        kind: coursePosts.kind,
        title: coursePosts.title,
        createdAt: coursePosts.createdAt,
        dueAt: assignments.dueAt,
        classId: classes.id,
        className: classes.name,
        courseId: classCourses.id,
        courseName: classCourses.name,
      })
      .from(coursePosts)
      .innerJoin(classCourses, eq(classCourses.id, coursePosts.courseId))
      .innerJoin(classes, eq(classes.id, classCourses.classId))
      .innerJoin(classMembers, eq(classMembers.classId, classes.id))
      .leftJoin(assignments, eq(assignments.id, coursePosts.assignmentId))
      .where(and(activeMember, eq(classCourses.archived, false)))
      .orderBy(desc(coursePosts.createdAt), desc(coursePosts.id))
      .limit(LATEST_POSTS),
    todaySchedule(user.id, user.timezone, now),
  ]);

  const courses = new Map<string, CourseRef>();
  for (const m of meetings)
    if (m.classId && m.courseId && !courses.has(m.courseId))
      courses.set(m.courseId, {
        classId: m.classId,
        className: m.className ?? '',
        courseId: m.courseId,
        courseName: m.course,
      });
  const reports = new Map(
    (await attendanceOn([...courses.keys()], date, user.id)).map((r) => [r.courseId, r]),
  );
  return {
    classCount: memberships,
    posts: posts.map((p) => ({
      ...p,
      createdAt: p.createdAt.toISOString(),
      dueAt: p.dueAt?.toISOString() ?? null,
    })),
    today: [...courses.values()].map((c) => {
      const r = reports.get(c.courseId);
      return {
        ...c,
        report: r ? { status: r.status, verified: r.verified, confirmations: r.confirmations } : null,
      };
    }),
  };
}
