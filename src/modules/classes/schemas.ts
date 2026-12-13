import { z } from 'zod';
import {
  colorField,
  dateField,
  dayField,
  END_AFTER_START,
  optText,
  reqText,
  timeField,
} from '../../lib/fields.js';
import {
  attendanceStatus,
  calendarOverrideKind,
  courseMode,
  examKind,
  studentAttendanceStatus,
} from '../../db/schema.js';
import { taskFields } from '../tasks/schemas.js';

const optDate = z.preprocess((v) => (v === '' || v === null ? null : v), dateField.nullable());

const classFields = {
  name: reqText(60, 'Nama kelas'),
  university: reqText(150, 'Universitas'),
  faculty: reqText(100, 'Fakultas'),
  studyProgram: reqText(100, 'Program studi'),
  term: optText(30, 'Semester/tahun ajaran'),
  description: optText(500, 'Deskripsi'),
  joinMode: z.enum(['open', 'approval'], { error: 'Mode gabung tidak valid' }),
  semesterEndDate: optDate.optional(),
  totalMeetings: z.coerce
    .number()
    .int()
    .min(1, 'Minimal 1 pertemuan')
    .max(32, 'Maksimal 32 pertemuan')
    .optional(),
  currentMeeting: z.coerce
    .number()
    .int()
    .min(1, 'Minimal pertemuan 1')
    .max(32, 'Maksimal pertemuan 32')
    .optional(),
};

export const createClassSchema = z.object({ ...classFields, joinMode: classFields.joinMode.default('open') });

export const updateClassSchema = z
  .object({ ...classFields, joinOpen: z.boolean({ error: 'Harus true/false' }) })
  .partial()
  .strict();

/** Alfabet tanpa 0/O/1/I supaya mudah disalin dengan tangan. */
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** Samakan kode dari input (tanpa peka huruf besar-kecil, spasi, atau tanda hubung); null bila mustahil. */
export function normalizeCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.replace(/[\s-]/g, '').toUpperCase();
  return CODE_RE.test(code) ? code : null;
}

export const joinSchema = z.object({ code: reqText(40, 'Kode kelas') });
export const memberActionSchema = z.object({
  action: z.enum(['approve', 'make_kosma', 'make_wakosma', 'remove_wakosma'], { error: 'Aksi tidak valid' }),
});
export const deleteClassSchema = z.object({ confirmName: reqText(60, 'Nama kelas') });

const meetingSchema = z
  .object({
    dayOfWeek: dayField,
    startTime: timeField('Jam mulai'),
    endTime: timeField('Jam selesai'),
    room: optText(60, 'Ruang'),
  })
  .refine((v) => v.endTime > v.startTime, { path: ['endTime'], message: END_AFTER_START });

const optHttps = z.preprocess(
  (v) => (typeof v === 'string' && !v.trim() ? null : v),
  z
    .string()
    .trim()
    .max(500, 'Tautan terlalu panjang')
    .refine(isHttps, 'Tautan harus diawali https://')
    .nullable(),
);
const optWeight = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : v),
  z.coerce.number().int().min(0, 'Bobot 0–100%').max(100, 'Bobot 0–100%').nullable(),
);

const courseFields = {
  name: reqText(80, 'Nama mata kuliah'),
  code: optText(20, 'Kode mata kuliah'),
  lecturer: optText(100, 'Dosen'),
  color: colorField.optional(),
  meetings: z.array(meetingSchema, { error: 'Jadwal tidak valid' }).max(7, 'Maksimal 7 pertemuan per minggu'),
  mode: z.enum(courseMode.enumValues, { error: 'Mode kelas harus offline atau online' }).optional(),
  meetUrl: optHttps.optional(),
  maxAbsences: z.coerce.number().int().min(0, 'Minimal 0').max(16, 'Maksimal 16').optional(),
  weightUts: optWeight.optional(),
  weightUas: optWeight.optional(),
  weightIndividual: optWeight.optional(),
  weightGroup: optWeight.optional(),
};

export const createCourseSchema = z.object({ ...courseFields, meetings: courseFields.meetings.default([]) });
export const updateCourseSchema = z
  .object({ ...courseFields, archived: z.boolean({ error: 'Harus true/false' }) })
  .partial()
  .strict();

/** Pengaturan cepat mata kuliah oleh PJ (mode Online/Offline, link GMeet, maks absen, bobot nilai 100%). */
export const courseSettingsSchema = z
  .object({
    mode: z.enum(courseMode.enumValues, { error: 'Mode kelas harus offline atau online' }).optional(),
    meetUrl: optHttps.optional(),
    maxAbsences: z.coerce.number().int().min(0, 'Minimal 0').max(16, 'Maksimal 16').optional(),
    weightUts: optWeight.optional(),
    weightUas: optWeight.optional(),
    weightIndividual: optWeight.optional(),
    weightGroup: optWeight.optional(),
  })
  .strict();

export const materialLinkSchema = z.object({
  meetingNumber: z.coerce.number().int().min(1, 'Pertemuan 1–32').max(32, 'Pertemuan 1–32'),
  title: reqText(140, 'Judul materi'),
  url: reqText(500, 'Tautan materi').refine(isHttps, 'Tautan harus diawali https://'),
});

const optDatetime = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : v),
  taskFields.dueAt.nullable(),
);

const optMeetingNum = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? null : v),
  z.coerce.number().int().min(1, 'Pertemuan 1–32').max(32, 'Pertemuan 1–32').nullable(),
);

export const examSchema = z.object({
  kind: z.enum(examKind.enumValues, { error: 'Jenis harus UTS, UAS, atau Quiz' }),
  title: reqText(120, 'Judul evaluasi'),
  meetingNumber: optMeetingNum.optional(),
  examAt: optDatetime.optional(),
  location: optText(120, 'Lokasi / ruang'),
  notes: optText(2000, 'Teknis / kisi-kisi'),
});

export const updateExamSchema = examSchema.partial().strict();

export const calendarOverrideSchema = z.object({
  date: dateField,
  kind: z.enum(calendarOverrideKind.enumValues, { error: 'Pilih jenis perubahan' }),
  meetingNumber: optMeetingNum.optional(),
  note: optText(200, 'Catatan'),
});

export const recordStudentAttendanceSchema = z.object({
  meetingNumber: z.coerce.number().int().min(1).max(32),
  userId: z.uuid('Anggota tidak valid'),
  status: z.enum(studentAttendanceStatus.enumValues, { error: 'Status tidak valid' }),
  reason: optText(500, 'Alasan'),
});

export const leaveRequestSchema = z.object({
  meetingNumber: z.coerce.number().int().min(1).max(32),
  status: z.enum(['izin', 'sakit'], { error: 'Pilih izin atau sakit' }),
  reason: reqText(500, 'Alasan izin/sakit'),
});

export const verifyLeaveSchema = z.object({
  decision: z.enum(['approved', 'rejected'], { error: 'Pilih setujui atau tolak' }),
});
export const pjsSchema = z.object({
  userIds: z
    .array(z.uuid('Anggota tidak valid'), { error: 'Pilih anggota' })
    .max(5, 'Maksimal 5 PJ per mata kuliah')
    .transform((ids) => [...new Set(ids)]),
});

function isHttps(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const postFields = {
  title: reqText(120, 'Judul'),
  body: reqText(4000, 'Isi'),
  links: z
    .array(
      z.object({
        label: reqText(40, 'Nama tautan'),
        url: reqText(300, 'Alamat tautan').refine(isHttps, 'Tautan harus diawali https://'),
      }),
      { error: 'Tautan tidak valid' },
    )
    .max(5, 'Maksimal 5 tautan'),
  pinned: z.boolean({ error: 'Harus true/false' }),
};

const newPost = {
  ...postFields,
  links: postFields.links.default([]),
  pinned: postFields.pinned.default(false),
};

export const createPostSchema = z.discriminatedUnion(
  'kind',
  [
    z.object({ kind: z.literal('info'), ...newPost }),
    z.object({
      kind: z.literal('assignment'),
      ...newPost,
      dueAt: taskFields.dueAt.refine((v) => v.getTime() > Date.now(), 'Deadline sudah lewat'),
      priority: taskFields.priority.default('medium'),
    }),
  ],
  { error: 'Jenis posting harus info atau penugasan' },
);

export const updatePostSchema = z
  .object({ ...postFields, dueAt: taskFields.dueAt, priority: taskFields.priority })
  .partial()
  .strict();

export const feedQuery = z.object({ before: z.uuid('Halaman tidak valid').optional() });

export const attendanceSchema = z.object({
  meetingDate: dateField,
  status: z.enum(attendanceStatus.enumValues, { error: 'Pilih status kehadiran' }),
  note: optText(200, 'Catatan'),
});
export const attendanceQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });

export type AttendanceInput = z.output<typeof attendanceSchema>;
export type CreatePostInput = z.output<typeof createPostSchema>;
export type UpdatePostInput = z.output<typeof updatePostSchema>;
export type CreateCourseInput = z.output<typeof createCourseSchema>;
export type UpdateCourseInput = z.output<typeof updateCourseSchema>;
export type CourseSettingsInput = z.output<typeof courseSettingsSchema>;
export type CreateClassInput = z.output<typeof createClassSchema>;
export type UpdateClassInput = z.output<typeof updateClassSchema>;
export type ExamInput = z.output<typeof examSchema>;
export type UpdateExamInput = z.output<typeof updateExamSchema>;
export type CalendarOverrideInput = z.output<typeof calendarOverrideSchema>;
