import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { getDb, type DbLike, type Tx } from '../../db/client.js';
import {
  attendanceConfirmations,
  attendanceReports,
  classMembers,
  coursePjs,
  users,
  type AttendanceReport,
  type ClassCourse,
  type Notification,
  type User,
} from '../../db/schema.js';
import { AppError, conflict, notFound, validationError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { addDays, formatDateShort, localDateString, startOfLocalDate } from '../../lib/time.js';
import { insertNotifications, pushInBackground } from '../notifications/notify.js';
import type { CourseAccess } from './access.js';
import type { AttendanceInput } from './schemas.js';

const REPORT_NOT_FOUND = 'Laporan kehadiran tidak ditemukan.';
const RANGE_DAYS = 7;

export const STATUS_TEXT: Record<AttendanceReport['status'], string> = {
  hadir: 'hadir',
  terlambat: 'terlambat',
  tidak_hadir: 'tidak hadir',
  online: 'mengajar daring',
  diganti_tugas: 'mengganti kuliah dengan tugas',
};

export interface AttendanceView {
  id: string;
  meetingDate: string;
  status: AttendanceReport['status'];
  note: string | null;
  verified: boolean;
  verifiedByName: string | null;
  confirmations: number;
  reportedByName: string | null;
  mine: { confirmed: boolean; reported: boolean };
}

/** Laporan untuk banyak mata kuliah sekaligus (dipakai halaman mata kuliah dan Beranda). */
async function selectReports(
  userId: string,
  where: ReturnType<typeof and>,
  limit: number,
): Promise<Array<AttendanceView & { courseId: string }>> {
  const reporter = alias(users, 'reporter');
  const verifier = alias(users, 'verifier');
  const rows = await getDb()
    .select({
      r: attendanceReports,
      reportedByName: reporter.name,
      verifiedByName: verifier.name,
      confirmations: sql<number>`(select count(*)::int from attendance_confirmations c where c.report_id = ${attendanceReports.id})`,
      confirmed: sql<boolean>`exists (select 1 from attendance_confirmations c where c.report_id = ${attendanceReports.id} and c.user_id = ${userId})`,
    })
    .from(attendanceReports)
    .leftJoin(reporter, eq(reporter.id, attendanceReports.reportedBy))
    .leftJoin(verifier, eq(verifier.id, attendanceReports.verifiedBy))
    .where(where)
    .orderBy(desc(attendanceReports.meetingDate))
    .limit(limit);
  return rows.map(({ r, ...x }) => ({
    id: r.id,
    courseId: r.courseId,
    meetingDate: r.meetingDate,
    status: r.status,
    note: r.note,
    verified: r.verifiedAt !== null,
    verifiedByName: x.verifiedByName,
    confirmations: x.confirmations,
    reportedByName: x.reportedByName,
    mine: { confirmed: x.confirmed, reported: r.reportedBy === userId },
  }));
}

export const attendanceHistory = (courseId: string, userId: string, limit: number) =>
  selectReports(userId, eq(attendanceReports.courseId, courseId), limit);

export const attendanceOn = (courseIds: string[], date: string, userId: string) =>
  courseIds.length
    ? selectReports(
        userId,
        and(inArray(attendanceReports.courseId, courseIds), eq(attendanceReports.meetingDate, date)),
        courseIds.length,
      )
    : Promise.resolve([]);

async function viewOf(reportId: string, userId: string): Promise<AttendanceView> {
  const [view] = await selectReports(userId, eq(attendanceReports.id, reportId), 1);
  if (!view) throw notFound(REPORT_NOT_FOUND);
  return view;
}

/** Yang boleh memverifikasi di mata kuliah ini: kosma, wakosma, dan PJ-nya. */
export async function courseManagerIds(db: DbLike, course: ClassCourse): Promise<string[]> {
  const rows = await db
    .selectDistinct({ id: classMembers.userId })
    .from(classMembers)
    .leftJoin(coursePjs, and(eq(coursePjs.userId, classMembers.userId), eq(coursePjs.courseId, course.id)))
    .where(
      and(
        eq(classMembers.classId, course.classId),
        eq(classMembers.status, 'active'),
        or(inArray(classMembers.role, ['kosma', 'wakosma']), eq(coursePjs.courseId, course.id)),
      ),
    );
  return rows.map((r) => r.id);
}

/** Laporan baru dari anggota biasa: minta PJ, kosma, dan wakosma memverifikasi. */
async function notifyManagers(
  tx: Tx,
  course: ClassCourse,
  report: AttendanceReport,
  reporter: User,
): Promise<Notification[]> {
  const managers = await courseManagerIds(tx, course);
  return insertNotifications(
    tx,
    managers.map((id) => ({
      userId: id,
      kind: 'class_attendance' as const,
      dedupeKey: `class_attendance:report:${report.id}:${id}`,
      title: `Ada laporan kehadiran dosen ${course.name}, mohon diverifikasi`,
      body: `${dateText(report)}: dosen ${STATUS_TEXT[report.status]}. Dilaporkan oleh ${reporter.name}.`,
      url: courseUrl(course),
    })),
  );
}

async function notifyVerified(
  tx: Tx,
  course: ClassCourse,
  report: AttendanceReport,
): Promise<Notification[]> {
  const members = await tx
    .select({ id: classMembers.userId })
    .from(classMembers)
    .where(and(eq(classMembers.classId, course.classId), eq(classMembers.status, 'active')));
  return insertNotifications(
    tx,
    members.map((m) => ({
      userId: m.id,
      kind: 'class_attendance' as const,
      dedupeKey: `class_attendance:verified:${report.id}:${report.verifiedAt?.getTime()}:${m.id}`,
      title: `${course.name}: dosen ${STATUS_TEXT[report.status]}. Diverifikasi PJ`,
      body: [dateText(report), report.note].filter(Boolean).join(' · '),
      url: courseUrl(course),
    })),
  );
}

export const courseUrl = (c: ClassCourse) => `/#matkul?kelas=${c.classId}&id=${c.id}`;
const dateText = (r: AttendanceReport) => formatDateShort(startOfLocalDate(r.meetingDate));

/**
 * Lapor kehadiran dosen. Anggota biasa hanya bila tanggal itu belum dilaporkan; PJ/kosma boleh
 * mengoreksi laporan yang ada, langsung terverifikasi, dan konfirmasi lama dihapus.
 */
export async function reportAttendance(
  { course, canManage }: CourseAccess,
  user: User,
  input: AttendanceInput,
): Promise<{ created: boolean; report: AttendanceView }> {
  const today = localDateString(new Date());
  if (input.meetingDate < addDays(today, -RANGE_DAYS) || input.meetingDate > addDays(today, RANGE_DAYS))
    throw validationError({ meetingDate: `Tanggal harus dalam ${RANGE_DAYS} hari dari hari ini` });
  const verification = canManage ? { verifiedBy: user.id, verifiedAt: new Date() } : {};
  const result = await getDb().transaction(async (tx) => {
    const [created] = await tx
      .insert(attendanceReports)
      .values({ ...input, ...verification, courseId: course.id, reportedBy: user.id })
      .onConflictDoNothing({ target: [attendanceReports.courseId, attendanceReports.meetingDate] })
      .returning();
    if (created)
      return {
        id: created.id,
        created: true,
        notes: canManage
          ? await notifyVerified(tx, course, created)
          : await notifyManagers(tx, course, created, user),
      };
    if (!canManage)
      throw conflict('Pertemuan tanggal ini sudah dilaporkan. Konfirmasi laporan yang ada saja.');
    const [prev] = await tx
      .select()
      .from(attendanceReports)
      .where(
        and(eq(attendanceReports.courseId, course.id), eq(attendanceReports.meetingDate, input.meetingDate)),
      )
      .for('update');
    if (!prev) throw notFound(REPORT_NOT_FOUND);
    await tx.delete(attendanceConfirmations).where(eq(attendanceConfirmations.reportId, prev.id));
    const [updated] = await tx
      .update(attendanceReports)
      .set({ status: input.status, note: input.note, ...verification })
      .where(eq(attendanceReports.id, prev.id))
      .returning();
    const news = updated && (!prev.verifiedAt || prev.status !== updated.status);
    return { id: prev.id, created: false, notes: news ? await notifyVerified(tx, course, updated) : [] };
  });
  void pushInBackground(result.notes);
  return { created: result.created, report: await viewOf(result.id, user.id) };
}

async function getReport(tx: Tx, courseId: string, rawId: unknown): Promise<AttendanceReport> {
  const id = requireUuid(rawId, REPORT_NOT_FOUND);
  const [report] = await tx
    .select()
    .from(attendanceReports)
    .where(and(eq(attendanceReports.id, id), eq(attendanceReports.courseId, courseId)))
    .for('update');
  if (!report) throw notFound(REPORT_NOT_FOUND);
  return report;
}

/** Konfirmasi dari anggota biasa: sekali per laporan dan bukan oleh pelapornya. */
export async function confirmAttendance(
  { course, canManage }: CourseAccess,
  userId: string,
  rawReportId: unknown,
): Promise<AttendanceView> {
  const id = await getDb().transaction(async (tx) => {
    const report = await getReport(tx, course.id, rawReportId);
    if (canManage) throw new AppError(403, 'FORBIDDEN', 'PJ dan kosma memakai tombol Verifikasi.');
    if (report.reportedBy === userId) throw conflict('Laporan sendiri tidak perlu dikonfirmasi.');
    const added = await tx
      .insert(attendanceConfirmations)
      .values({ reportId: report.id, userId })
      .onConflictDoNothing()
      .returning();
    if (!added.length) throw conflict('Kamu sudah mengonfirmasi laporan ini.');
    return report.id;
  });
  return viewOf(id, userId);
}

/** Verifikasi oleh PJ/kosma; memanggil ulang tidak mengirim notifikasi lagi. */
export async function verifyAttendance(
  { course }: CourseAccess,
  userId: string,
  rawReportId: unknown,
): Promise<AttendanceView> {
  const { id, notes } = await getDb().transaction(async (tx) => {
    const report = await getReport(tx, course.id, rawReportId);
    if (report.verifiedAt) return { id: report.id, notes: [] };
    const [verified] = await tx
      .update(attendanceReports)
      .set({ verifiedBy: userId, verifiedAt: new Date() })
      .where(eq(attendanceReports.id, report.id))
      .returning();
    return { id: report.id, notes: verified ? await notifyVerified(tx, course, verified) : [] };
  });
  void pushInBackground(notes);
  return viewOf(id, userId);
}
