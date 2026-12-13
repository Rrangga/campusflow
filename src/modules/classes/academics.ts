/**
 * Fitur akademik per mata kuliah (Sprint Kelas v2):
 * - Arsip materi per pertemuan (1..totalMeetings): berkas atau tautan (REV-03)
 * - Pengumuman evaluasi UTS/UAS/Quiz dari PJ (REV-05)
 * - Rekap presensi mahasiswa & pengajuan izin/sakit dengan bukti surat (REV-06)
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import {
  classCourseMeetings,
  classMembers,
  courseCalendarOverrides,
  courseExams,
  courseMaterials,
  studentAttendance,
  users,
  type Class,
  type ClassCourse,
  type CourseCalendarOverride,
  type CourseExam,
  type CourseMaterial,
  type StudentAttendance,
} from '../../db/schema.js';
import { AppError, notFound, validationError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { localDateString } from '../../lib/time.js';
import { predictCourseMeetings } from '../calendar/service.js';
import type { CalendarOverrideInput, ExamInput, UpdateExamInput } from './schemas.js';

const MATERIAL_NOT_FOUND = 'Materi tidak ditemukan.';
const EXAM_NOT_FOUND = 'Info evaluasi tidak ditemukan.';
const RECORD_NOT_FOUND = 'Catatan kehadiran tidak ditemukan.';
const MAX_MATERIALS_PER_COURSE = 120;
const MAX_EXAMS_PER_COURSE = 30;

// ---------- Materi per pertemuan (REV-03) ----------

export interface MaterialView {
  id: string;
  meetingNumber: number;
  title: string;
  url: string | null;
  fileName: string | null;
  mime: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

const toMaterialView = (
  m: Pick<
    CourseMaterial,
    'id' | 'meetingNumber' | 'title' | 'url' | 'fileName' | 'mime' | 'sizeBytes' | 'createdAt'
  >,
): MaterialView => ({
  id: m.id,
  meetingNumber: m.meetingNumber,
  title: m.title,
  url: m.url,
  fileName: m.fileName,
  mime: m.mime,
  sizeBytes: m.sizeBytes,
  createdAt: m.createdAt.toISOString(),
});

export async function listMaterials(courseId: string): Promise<MaterialView[]> {
  const rows = await getDb()
    .select({
      id: courseMaterials.id,
      meetingNumber: courseMaterials.meetingNumber,
      title: courseMaterials.title,
      url: courseMaterials.url,
      fileName: courseMaterials.fileName,
      mime: courseMaterials.mime,
      sizeBytes: courseMaterials.sizeBytes,
      createdAt: courseMaterials.createdAt,
    })
    .from(courseMaterials)
    .where(eq(courseMaterials.courseId, courseId))
    .orderBy(asc(courseMaterials.meetingNumber), asc(courseMaterials.createdAt));
  return rows.map(toMaterialView);
}

async function assertMaterialLimit(courseId: string): Promise<void> {
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(courseMaterials)
    .where(eq(courseMaterials.courseId, courseId));
  if ((row?.n ?? 0) >= MAX_MATERIALS_PER_COURSE)
    throw new AppError(409, 'MATERIAL_LIMIT', `Maksimal ${MAX_MATERIALS_PER_COURSE} materi per mata kuliah.`);
}

export async function addMaterialLink(
  courseId: string,
  userId: string,
  input: { meetingNumber: number; title: string; url: string },
): Promise<MaterialView> {
  await assertMaterialLimit(courseId);
  const [row] = await getDb()
    .insert(courseMaterials)
    .values({
      courseId,
      meetingNumber: input.meetingNumber,
      title: input.title,
      url: input.url,
      uploadedBy: userId,
    })
    .returning();
  if (!row) throw new Error('gagal menyimpan materi');
  return toMaterialView(row);
}

export async function addMaterialFile(
  courseId: string,
  userId: string,
  input: { meetingNumber: number; title: string; fileName: string; mime: string; content: Buffer },
): Promise<MaterialView> {
  await assertMaterialLimit(courseId);
  const [row] = await getDb()
    .insert(courseMaterials)
    .values({
      courseId,
      meetingNumber: input.meetingNumber,
      title: input.title,
      fileName: input.fileName,
      mime: input.mime,
      sizeBytes: input.content.length,
      content: input.content,
      uploadedBy: userId,
    })
    .returning();
  if (!row) throw new Error('gagal menyimpan materi');
  return toMaterialView(row);
}

export async function downloadMaterial(
  courseId: string,
  rawId: unknown,
): Promise<{ fileName: string; mime: string; content: Buffer }> {
  const id = requireUuid(rawId, MATERIAL_NOT_FOUND);
  const [row] = await getDb()
    .select({
      fileName: courseMaterials.fileName,
      mime: courseMaterials.mime,
      content: courseMaterials.content,
    })
    .from(courseMaterials)
    .where(and(eq(courseMaterials.id, id), eq(courseMaterials.courseId, courseId)))
    .limit(1);
  if (!row?.fileName || !row.mime || !row.content) throw notFound(MATERIAL_NOT_FOUND);
  return { fileName: row.fileName, mime: row.mime, content: row.content };
}

export async function deleteMaterial(courseId: string, rawId: unknown): Promise<void> {
  const id = requireUuid(rawId, MATERIAL_NOT_FOUND);
  const rows = await getDb()
    .delete(courseMaterials)
    .where(and(eq(courseMaterials.id, id), eq(courseMaterials.courseId, courseId)))
    .returning({ id: courseMaterials.id });
  if (!rows.length) throw notFound(MATERIAL_NOT_FOUND);
}

// ---------- Evaluasi UTS / UAS / Quiz (REV-05) ----------

export interface ExamView {
  id: string;
  kind: CourseExam['kind'];
  title: string;
  meetingNumber: number | null;
  examAt: string | null;
  location: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

const toExamView = (e: CourseExam): ExamView => ({
  id: e.id,
  kind: e.kind,
  title: e.title,
  meetingNumber: e.meetingNumber,
  examAt: e.examAt ? e.examAt.toISOString() : null,
  location: e.location,
  notes: e.notes,
  createdAt: e.createdAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

export async function listExams(courseId: string): Promise<ExamView[]> {
  const rows = await getDb()
    .select()
    .from(courseExams)
    .where(eq(courseExams.courseId, courseId))
    .orderBy(asc(courseExams.examAt), asc(courseExams.createdAt));
  return rows.map(toExamView);
}

export async function createExam(courseId: string, userId: string, input: ExamInput): Promise<ExamView> {
  const [cnt] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(courseExams)
    .where(eq(courseExams.courseId, courseId));
  if ((cnt?.n ?? 0) >= MAX_EXAMS_PER_COURSE)
    throw new AppError(
      409,
      'EXAM_LIMIT',
      `Maksimal ${MAX_EXAMS_PER_COURSE} pengumuman evaluasi per mata kuliah.`,
    );
  const [row] = await getDb()
    .insert(courseExams)
    .values({
      courseId,
      kind: input.kind,
      title: input.title,
      meetingNumber: input.meetingNumber ?? null,
      examAt: input.examAt ?? null,
      location: input.location ?? null,
      notes: input.notes ?? null,
      createdBy: userId,
    })
    .returning();
  if (!row) throw new Error('gagal menyimpan evaluasi');
  return toExamView(row);
}

export async function updateExam(
  courseId: string,
  rawId: unknown,
  patch: UpdateExamInput,
): Promise<ExamView> {
  const id = requireUuid(rawId, EXAM_NOT_FOUND);
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const [row] = await getDb()
    .update(courseExams)
    .set({ ...set, updatedAt: new Date() })
    .where(and(eq(courseExams.id, id), eq(courseExams.courseId, courseId)))
    .returning();
  if (!row) throw notFound(EXAM_NOT_FOUND);
  return toExamView(row);
}

export async function deleteExam(courseId: string, rawId: unknown): Promise<void> {
  const id = requireUuid(rawId, EXAM_NOT_FOUND);
  const rows = await getDb()
    .delete(courseExams)
    .where(and(eq(courseExams.id, id), eq(courseExams.courseId, courseId)))
    .returning({ id: courseExams.id });
  if (!rows.length) throw notFound(EXAM_NOT_FOUND);
}

// ---------- Presensi mahasiswa & pengajuan izin/sakit (REV-06) ----------

export interface StudentAttendanceItem {
  id: string;
  userId: string;
  meetingNumber: number;
  status: StudentAttendance['status'];
  reason: string | null;
  proofFileName: string | null;
  requestStatus: StudentAttendance['requestStatus'];
  updatedAt: string;
}

const toRecordView = (
  r: Pick<
    StudentAttendance,
    'id' | 'userId' | 'meetingNumber' | 'status' | 'reason' | 'proofFileName' | 'requestStatus' | 'updatedAt'
  >,
): StudentAttendanceItem => ({
  id: r.id,
  userId: r.userId,
  meetingNumber: r.meetingNumber,
  status: r.status,
  reason: r.reason,
  proofFileName: r.proofFileName,
  requestStatus: r.requestStatus,
  updatedAt: r.updatedAt.toISOString(),
});

/** Hitung jumlah tidak hadir (izin/sakit/alpha yang tidak ditolak). */
const isAbsence = (r: {
  status: StudentAttendance['status'];
  requestStatus: StudentAttendance['requestStatus'];
}) => r.status !== 'hadir' && r.requestStatus !== 'rejected';

export async function getStudentAttendanceSummary(
  course: ClassCourse,
  classId: string,
  viewerId: string,
  canManage: boolean,
  meetingNumber?: number,
) {
  const records = await getDb()
    .select({
      id: studentAttendance.id,
      userId: studentAttendance.userId,
      meetingNumber: studentAttendance.meetingNumber,
      status: studentAttendance.status,
      reason: studentAttendance.reason,
      proofFileName: studentAttendance.proofFileName,
      requestStatus: studentAttendance.requestStatus,
      updatedAt: studentAttendance.updatedAt,
    })
    .from(studentAttendance)
    .where(
      canManage
        ? eq(studentAttendance.courseId, course.id)
        : and(eq(studentAttendance.courseId, course.id), eq(studentAttendance.userId, viewerId)),
    )
    .orderBy(asc(studentAttendance.meetingNumber));

  const mine = records.filter((r) => r.userId === viewerId);
  const myAbsences = mine.filter(isAbsence).length;
  const mySummary = {
    hadir: mine.filter((r) => r.status === 'hadir').length,
    izin: mine.filter((r) => r.status === 'izin' && r.requestStatus !== 'rejected').length,
    sakit: mine.filter((r) => r.status === 'sakit' && r.requestStatus !== 'rejected').length,
    alpha: mine.filter((r) => r.status === 'alpha').length,
    absencesUsed: myAbsences,
    absencesRemaining: Math.max(0, course.maxAbsences - myAbsences),
    maxAbsences: course.maxAbsences,
    records: mine.map(toRecordView),
  };

  if (!canManage) return { mine: mySummary };

  const members = await getDb()
    .select({
      id: users.id,
      name: users.name,
      nim: users.nim,
      whatsapp: users.whatsapp,
      avatarUpdatedAt: users.avatarUpdatedAt,
    })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.userId))
    .where(and(eq(classMembers.classId, classId), eq(classMembers.status, 'active')))
    .orderBy(asc(users.name));

  const byUser = new Map<string, typeof records>();
  for (const r of records) {
    const list = byUser.get(r.userId) ?? [];
    list.push(r);
    byUser.set(r.userId, list);
  }

  const roster = members.map((m) => {
    const list = byUser.get(m.id) ?? [];
    const used = list.filter(isAbsence).length;
    const current = meetingNumber ? (list.find((r) => r.meetingNumber === meetingNumber) ?? null) : null;
    return {
      userId: m.id,
      name: m.name,
      nim: m.nim,
      whatsapp: m.whatsapp,
      avatarUrl: m.avatarUpdatedAt ? `/api/users/${m.id}/avatar?v=${m.avatarUpdatedAt.getTime()}` : null,
      hadir: list.filter((r) => r.status === 'hadir').length,
      izin: list.filter((r) => r.status === 'izin' && r.requestStatus !== 'rejected').length,
      sakit: list.filter((r) => r.status === 'sakit' && r.requestStatus !== 'rejected').length,
      alpha: list.filter((r) => r.status === 'alpha').length,
      absencesUsed: used,
      absencesRemaining: Math.max(0, course.maxAbsences - used),
      currentRecord: current ? toRecordView(current) : null,
    };
  });

  const pendingRequests = records
    .filter((r) => r.requestStatus === 'pending')
    .map((r) => {
      const m = members.find((x) => x.id === r.userId);
      return { ...toRecordView(r), studentName: m?.name ?? 'Anggota' };
    });

  return { mine: mySummary, roster, pendingRequests };
}

export async function recordStudentAttendance(
  course: ClassCourse,
  classId: string,
  recorderId: string,
  input: {
    meetingNumber: number;
    userId: string;
    status: StudentAttendance['status'];
    reason?: string | null;
  },
): Promise<StudentAttendanceItem> {
  const [member] = await getDb()
    .select({ id: classMembers.userId })
    .from(classMembers)
    .where(
      and(
        eq(classMembers.classId, classId),
        eq(classMembers.userId, input.userId),
        eq(classMembers.status, 'active'),
      ),
    )
    .limit(1);
  if (!member) throw validationError({ userId: 'Mahasiswa bukan anggota aktif kelas ini' });
  const [row] = await getDb()
    .insert(studentAttendance)
    .values({
      courseId: course.id,
      userId: input.userId,
      meetingNumber: input.meetingNumber,
      status: input.status,
      reason: input.reason ?? null,
      requestStatus: null,
      recordedBy: recorderId,
      verifiedBy: recorderId,
    })
    .onConflictDoUpdate({
      target: [studentAttendance.courseId, studentAttendance.userId, studentAttendance.meetingNumber],
      set: {
        status: input.status,
        reason: input.reason ?? null,
        requestStatus: null,
        recordedBy: recorderId,
        verifiedBy: recorderId,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error('gagal mencatat presensi');
  return toRecordView(row);
}

export async function submitLeaveRequest(
  course: ClassCourse,
  userId: string,
  input: { meetingNumber: number; status: 'izin' | 'sakit'; reason: string },
): Promise<StudentAttendanceItem> {
  const [row] = await getDb()
    .insert(studentAttendance)
    .values({
      courseId: course.id,
      userId,
      meetingNumber: input.meetingNumber,
      status: input.status,
      reason: input.reason,
      requestStatus: 'pending',
      recordedBy: userId,
    })
    .onConflictDoUpdate({
      target: [studentAttendance.courseId, studentAttendance.userId, studentAttendance.meetingNumber],
      set: {
        status: input.status,
        reason: input.reason,
        proofFileName: null,
        proofMime: null,
        proofContent: null,
        requestStatus: 'pending',
        verifiedBy: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error('gagal mengajukan izin');
  return toRecordView(row);
}

export async function attachLeaveProof(
  courseId: string,
  userId: string,
  rawId: unknown,
  proof: { fileName: string; mime: string; content: Buffer },
): Promise<StudentAttendanceItem> {
  const id = requireUuid(rawId, RECORD_NOT_FOUND);
  const [existing] = await getDb()
    .select({ id: studentAttendance.id, requestStatus: studentAttendance.requestStatus })
    .from(studentAttendance)
    .where(
      and(
        eq(studentAttendance.id, id),
        eq(studentAttendance.courseId, courseId),
        eq(studentAttendance.userId, userId),
      ),
    )
    .limit(1);
  if (!existing) throw notFound(RECORD_NOT_FOUND);
  if (existing.requestStatus !== 'pending')
    throw new AppError(409, 'LEAVE_LOCKED', 'Pengajuan ini sudah diverifikasi PJ. Ajukan ulang bila perlu.');
  const [row] = await getDb()
    .update(studentAttendance)
    .set({
      proofFileName: proof.fileName,
      proofMime: proof.mime,
      proofContent: proof.content,
      updatedAt: new Date(),
    })
    .where(eq(studentAttendance.id, existing.id))
    .returning();
  if (!row) throw notFound(RECORD_NOT_FOUND);
  return toRecordView(row);
}

export async function verifyLeaveRequest(
  courseId: string,
  verifierId: string,
  rawId: unknown,
  decision: 'approved' | 'rejected',
): Promise<StudentAttendanceItem> {
  const id = requireUuid(rawId, RECORD_NOT_FOUND);
  const [row] = await getDb()
    .update(studentAttendance)
    .set({
      requestStatus: decision,
      verifiedBy: verifierId,
      ...(decision === 'rejected' ? { status: 'alpha' as const } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(studentAttendance.id, id), eq(studentAttendance.courseId, courseId)))
    .returning();
  if (!row) throw notFound(RECORD_NOT_FOUND);
  return toRecordView(row);
}

export async function downloadLeaveProof(
  courseId: string,
  viewerId: string,
  canManage: boolean,
  rawId: unknown,
): Promise<{ fileName: string; mime: string; content: Buffer }> {
  const id = requireUuid(rawId, RECORD_NOT_FOUND);
  const [row] = await getDb()
    .select({
      userId: studentAttendance.userId,
      fileName: studentAttendance.proofFileName,
      mime: studentAttendance.proofMime,
      content: studentAttendance.proofContent,
    })
    .from(studentAttendance)
    .where(and(eq(studentAttendance.id, id), eq(studentAttendance.courseId, courseId)))
    .limit(1);
  if (!row?.fileName || !row.mime || !row.content) throw notFound(RECORD_NOT_FOUND);
  if (!canManage && row.userId !== viewerId) throw notFound(RECORD_NOT_FOUND);
  return { fileName: row.fileName, mime: row.mime, content: row.content };
}

// ---------- Perubahan kalender & prediksi pertemuan terakhir ----------

const OVERRIDE_NOT_FOUND = 'Perubahan kalender tidak ditemukan.';

export interface CalendarOverrideView {
  id: string;
  date: string;
  kind: CourseCalendarOverride['kind'];
  meetingNumber: number | null;
  note: string | null;
}

const toOverrideView = (o: CourseCalendarOverride): CalendarOverrideView => ({
  id: o.id,
  date: o.date,
  kind: o.kind,
  meetingNumber: o.meetingNumber,
  note: o.note,
});

export async function listCalendarOverrides(
  cls: Pick<Class, 'currentMeeting' | 'totalMeetings' | 'semesterEndDate'>,
  courseId: string,
  tz: string,
): Promise<{ overrides: CalendarOverrideView[]; predictedLastDate: string | null }> {
  const [rows, slots] = await Promise.all([
    getDb()
      .select()
      .from(courseCalendarOverrides)
      .where(eq(courseCalendarOverrides.courseId, courseId))
      .orderBy(asc(courseCalendarOverrides.date)),
    getDb()
      .select({ dayOfWeek: classCourseMeetings.dayOfWeek })
      .from(classCourseMeetings)
      .where(eq(classCourseMeetings.courseId, courseId)),
  ]);
  const pred = predictCourseMeetings({
    daysOfWeek: slots.map((s) => s.dayOfWeek),
    currentMeeting: cls.currentMeeting,
    totalMeetings: cls.totalMeetings,
    semesterEndDate: cls.semesterEndDate,
    overrides: new Map(rows.map((r) => [r.date, r])),
    today: localDateString(new Date(), tz),
  });
  return { overrides: rows.map(toOverrideView), predictedLastDate: pred.predictedLastDate };
}

export async function upsertCalendarOverride(
  courseId: string,
  userId: string,
  input: CalendarOverrideInput,
): Promise<CalendarOverrideView> {
  const [row] = await getDb()
    .insert(courseCalendarOverrides)
    .values({
      courseId,
      date: input.date,
      kind: input.kind,
      meetingNumber: input.meetingNumber ?? null,
      note: input.note ?? null,
      createdBy: userId,
    })
    .onConflictDoUpdate({
      target: [courseCalendarOverrides.courseId, courseCalendarOverrides.date],
      set: {
        kind: input.kind,
        meetingNumber: input.meetingNumber ?? null,
        note: input.note ?? null,
        createdBy: userId,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error('gagal menyimpan perubahan kalender');
  return toOverrideView(row);
}

export async function deleteCalendarOverride(courseId: string, rawId: unknown): Promise<void> {
  const id = requireUuid(rawId, OVERRIDE_NOT_FOUND);
  const rows = await getDb()
    .delete(courseCalendarOverrides)
    .where(and(eq(courseCalendarOverrides.id, id), eq(courseCalendarOverrides.courseId, courseId)))
    .returning({ id: courseCalendarOverrides.id });
  if (!rows.length) throw notFound(OVERRIDE_NOT_FOUND);
}
