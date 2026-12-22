/**
 * Fitur akademik per mata kuliah (Sprint Kelas v2):
 * - Arsip materi per pertemuan (1..totalMeetings): berkas atau tautan (REV-03)
 * - Pengumuman evaluasi UTS/UAS/Quiz dari PJ (REV-05)
 * - Rekap presensi mahasiswa & pengajuan izin/sakit dengan bukti surat (REV-06)
 */
import { and, asc, eq, ne, or, sql } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import {
  classCourseMeetings,
  classCourses,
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
  type User,
} from '../../db/schema.js';
import { AppError, notFound, validationError } from '../../lib/errors.js';
import { MB } from '../../lib/files.js';
import { requireUuid } from '../../lib/ids.js';
import { formatDateShort, formatDueShort, localDateString, startOfLocalDate } from '../../lib/time.js';
import { predictCourseMeetings } from '../calendar/service.js';
import { insertNotifications, pushInBackground } from '../notifications/notify.js';
import { isClassAdmin, type CourseAccess } from './access.js';
import { courseManagerIds, courseUrl } from './attendance.js';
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

/** Berkas materi dan silabus disimpan di database, jadi total per kelas dibatasi agar disk dan backup terjaga. */
export async function assertClassStorage(classId: string, addBytes: number, maxMb: number): Promise<void> {
  const [row] = await getDb()
    .select({
      bytes: sql<string>`coalesce(sum(coalesce(octet_length(${classCourses.syllabusContent}), 0) + (select coalesce(sum(m.size_bytes), 0) from course_materials m where m.course_id = class_courses.id)), 0)`,
    })
    .from(classCourses)
    .where(eq(classCourses.classId, classId));
  if (Number(row?.bytes ?? 0) + addBytes > maxMb * MB)
    throw new AppError(
      409,
      'CLASS_STORAGE',
      `Total berkas kelas melewati ${maxMb} MB. Hapus materi lama atau pakai tautan Google Drive.`,
    );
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

const KIND_LABEL: Record<CourseCalendarOverride['kind'], string> = {
  uts: 'UTS',
  uas: 'UAS',
  quiz: 'Quiz',
  holiday: 'Libur',
  reschedule: 'Kelas pengganti',
};

/** Beri tahu semua anggota aktif selain pelakunya tentang ujian atau perubahan jadwal. */
async function notifyMembers(
  course: ClassCourse,
  actorId: string,
  event: { key: string; title: string; body: string },
): Promise<void> {
  const members = await getDb()
    .select({ id: classMembers.userId })
    .from(classMembers)
    .where(
      and(
        eq(classMembers.classId, course.classId),
        eq(classMembers.status, 'active'),
        ne(classMembers.userId, actorId),
      ),
    );
  const notes = await insertNotifications(
    getDb(),
    members.map((m) => ({
      userId: m.id,
      kind: 'class_post' as const,
      dedupeKey: `${event.key}:${m.id}`,
      title: event.title,
      body: event.body,
      url: courseUrl(course),
    })),
  );
  void pushInBackground(notes);
}

const notifyExam = (course: ClassCourse, actorId: string, exam: CourseExam, changed: boolean) =>
  notifyMembers(course, actorId, {
    key: `class_exam:${exam.id}:${exam.updatedAt.getTime()}`,
    title: `${changed ? 'Perubahan ' : ''}${KIND_LABEL[exam.kind]} ${course.name}: ${exam.title}`,
    body: [exam.examAt ? formatDueShort(exam.examAt) : 'Jadwal belum ditentukan', exam.location]
      .filter(Boolean)
      .join(' · '),
  });

export async function createExam(course: ClassCourse, userId: string, input: ExamInput): Promise<ExamView> {
  const courseId = course.id;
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
  await notifyExam(course, userId, row, false);
  return toExamView(row);
}

/** Anggota hanya diberi tahu bila waktu, tempat, atau jenis ujiannya berubah. */
export async function updateExam(
  course: ClassCourse,
  userId: string,
  rawId: unknown,
  patch: UpdateExamInput,
): Promise<ExamView> {
  const id = requireUuid(rawId, EXAM_NOT_FOUND);
  const mine = and(eq(courseExams.id, id), eq(courseExams.courseId, course.id));
  const [prev] = await getDb().select().from(courseExams).where(mine).limit(1);
  const set = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  const [row] = await getDb()
    .update(courseExams)
    .set({ ...set, updatedAt: new Date() })
    .where(mine)
    .returning();
  if (!prev || !row) throw notFound(EXAM_NOT_FOUND);
  if (
    prev.examAt?.getTime() !== row.examAt?.getTime() ||
    prev.location !== row.location ||
    prev.kind !== row.kind
  )
    await notifyExam(course, userId, row, true);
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

/** Kolom tanpa isi surat, supaya `bytea` tidak ikut ditarik. */
const RECORD = {
  id: studentAttendance.id,
  userId: studentAttendance.userId,
  meetingNumber: studentAttendance.meetingNumber,
  status: studentAttendance.status,
  reason: studentAttendance.reason,
  proofFileName: studentAttendance.proofFileName,
  requestStatus: studentAttendance.requestStatus,
  updatedAt: studentAttendance.updatedAt,
};

type Tallied = Pick<StudentAttendance, 'status' | 'requestStatus'>;

/** Rekap satu mahasiswa. Izin/sakit baru dihitung setelah disetujui; semua ketidakhadiran memakai kuota. */
function tally(records: Tallied[], maxAbsences: number) {
  const n = (status: Tallied['status']) =>
    records.filter((r) => r.status === status && r.requestStatus !== 'pending').length;
  const used = records.filter((r) => r.status !== 'hadir').length;
  return {
    hadir: n('hadir'),
    izin: n('izin'),
    sakit: n('sakit'),
    alpha: n('alpha'),
    pending: records.filter((r) => r.requestStatus === 'pending').length,
    absencesUsed: used,
    absencesRemaining: Math.max(0, maxAbsences - used),
  };
}

/** Roster hanya untuk pengelola mata kuliah; NIM di dalamnya hanya untuk kosma dan wakosma (/privasi). */
export async function getStudentAttendanceSummary(
  { course, cls, role, canManage }: CourseAccess,
  viewerId: string,
  meetingNumber?: number,
) {
  const showNim = isClassAdmin(role);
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
  const mySummary = {
    ...tally(mine, course.maxAbsences),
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
    .where(and(eq(classMembers.classId, cls.id), eq(classMembers.status, 'active')))
    .orderBy(asc(users.name));

  const byUser = new Map<string, typeof records>();
  for (const r of records) {
    const list = byUser.get(r.userId) ?? [];
    list.push(r);
    byUser.set(r.userId, list);
  }

  const roster = members.map((m) => {
    const list = byUser.get(m.id) ?? [];
    const current = meetingNumber ? (list.find((r) => r.meetingNumber === meetingNumber) ?? null) : null;
    return {
      userId: m.id,
      name: m.name,
      ...(showNim ? { nim: m.nim } : {}),
      whatsapp: m.whatsapp,
      avatarUrl: m.avatarUpdatedAt ? `/api/users/${m.id}/avatar?v=${m.avatarUpdatedAt.getTime()}` : null,
      ...tally(list, course.maxAbsences),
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

/**
 * Pengajuan baru, atau ajukan ulang atas pengajuan yang masih menunggu/ditolak dan alpha dari PJ.
 * Hadir, izin, dan sakit yang sudah dipastikan PJ terkunci: perubahannya lewat PJ.
 */
export async function submitLeaveRequest(
  course: ClassCourse,
  user: Pick<User, 'id' | 'name'>,
  input: { meetingNumber: number; status: 'izin' | 'sakit'; reason: string },
): Promise<StudentAttendanceItem> {
  const managers = await courseManagerIds(getDb(), course);
  const { row, notes } = await getDb().transaction(async (tx) => {
    const request = { ...input, requestStatus: 'pending' as const, recordedBy: user.id };
    const [row] = await tx
      .insert(studentAttendance)
      .values({ ...request, courseId: course.id, userId: user.id })
      .onConflictDoUpdate({
        target: [studentAttendance.courseId, studentAttendance.userId, studentAttendance.meetingNumber],
        set: {
          ...request,
          proofFileName: null,
          proofMime: null,
          proofContent: null,
          verifiedBy: null,
          updatedAt: new Date(),
        },
        setWhere: or(eq(studentAttendance.requestStatus, 'pending'), eq(studentAttendance.status, 'alpha')),
      })
      .returning(RECORD);
    if (!row)
      throw new AppError(
        409,
        'LEAVE_LOCKED',
        `Presensi pertemuan ${input.meetingNumber} sudah dicatat PJ. Hubungi PJ bila ada yang keliru.`,
      );
    const notes = await insertNotifications(
      tx,
      managers
        .filter((id) => id !== user.id)
        .map((id) => ({
          userId: id,
          kind: 'class_attendance' as const,
          dedupeKey: `class_leave:${row.id}:${row.updatedAt.getTime()}:${id}`,
          title: `${user.name} mengajukan ${input.status} di ${course.name}`,
          body: `Pertemuan ${input.meetingNumber}. Buka mata kuliah untuk menyetujui atau menolak.`,
          url: courseUrl(course),
        })),
    );
    return { row, notes };
  });
  void pushInBackground(notes);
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

/** Hanya pengajuan yang masih menunggu; keputusan yang sudah ada diubah lewat pencatatan presensi. */
export async function verifyLeaveRequest(
  course: ClassCourse,
  verifierId: string,
  rawId: unknown,
  decision: 'approved' | 'rejected',
): Promise<StudentAttendanceItem> {
  const id = requireUuid(rawId, RECORD_NOT_FOUND);
  const mine = and(eq(studentAttendance.id, id), eq(studentAttendance.courseId, course.id));
  const [row] = await getDb()
    .update(studentAttendance)
    .set({
      requestStatus: decision,
      verifiedBy: verifierId,
      ...(decision === 'rejected' ? { status: 'alpha' as const } : {}),
      updatedAt: new Date(),
    })
    .where(and(mine, eq(studentAttendance.requestStatus, 'pending')))
    .returning(RECORD);
  if (!row) {
    const [exists] = await getDb().select({ id: studentAttendance.id }).from(studentAttendance).where(mine);
    if (!exists) throw notFound(RECORD_NOT_FOUND);
    throw new AppError(409, 'LEAVE_LOCKED', 'Pengajuan ini sudah diputuskan. Muat ulang halaman.');
  }
  if (row.userId !== verifierId) {
    const notes = await insertNotifications(getDb(), [
      {
        userId: row.userId,
        kind: 'class_attendance',
        dedupeKey: `class_leave_result:${row.id}:${row.updatedAt.getTime()}`,
        title: `Pengajuan izin/sakit ${course.name} ${decision === 'approved' ? 'disetujui' : 'ditolak'}`,
        body: `Pertemuan ${row.meetingNumber}${decision === 'rejected' ? ' dicatat Alpha. Kamu bisa mengajukan ulang dengan bukti.' : '.'}`,
        url: courseUrl(course),
      },
    ]);
    void pushInBackground(notes);
  }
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
  cls: Pick<Class, 'currentMeeting' | 'currentMeetingOn' | 'totalMeetings' | 'semesterEndDate'>,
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
    checkpointOn: cls.currentMeetingOn,
    totalMeetings: cls.totalMeetings,
    semesterEndDate: cls.semesterEndDate,
    overrides: new Map(rows.map((r) => [r.date, r])),
    today: localDateString(new Date(), tz),
  });
  return { overrides: rows.map(toOverrideView), predictedLastDate: pred.predictedLastDate };
}

export async function upsertCalendarOverride(
  course: ClassCourse,
  userId: string,
  input: CalendarOverrideInput,
): Promise<CalendarOverrideView> {
  const [row] = await getDb()
    .insert(courseCalendarOverrides)
    .values({
      courseId: course.id,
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
  if (row.date >= localDateString(new Date()))
    await notifyMembers(course, userId, {
      key: `class_calendar:${row.id}:${row.updatedAt.getTime()}`,
      title: `${KIND_LABEL[row.kind]} ${course.name}: ${formatDateShort(startOfLocalDate(row.date))}`,
      body: row.note ?? 'Jadwal di Kalender sudah diperbarui.',
    });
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
