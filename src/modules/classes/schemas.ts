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
import { attendanceStatus } from '../../db/schema.js';
import { taskFields } from '../tasks/schemas.js';

const classFields = {
  name: reqText(60, 'Nama kelas'),
  university: reqText(150, 'Universitas'),
  faculty: reqText(100, 'Fakultas'),
  studyProgram: reqText(100, 'Program studi'),
  term: optText(30, 'Semester/tahun ajaran'),
  description: optText(500, 'Deskripsi'),
  joinMode: z.enum(['open', 'approval'], { error: 'Mode gabung tidak valid' }),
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
  action: z.enum(['approve', 'make_kosma'], { error: 'Aksi tidak valid' }),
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

const courseFields = {
  name: reqText(80, 'Nama mata kuliah'),
  code: optText(20, 'Kode mata kuliah'),
  lecturer: optText(100, 'Dosen'),
  color: colorField.optional(),
  meetings: z.array(meetingSchema, { error: 'Jadwal tidak valid' }).max(7, 'Maksimal 7 pertemuan per minggu'),
};

export const createCourseSchema = z.object({ ...courseFields, meetings: courseFields.meetings.default([]) });
export const updateCourseSchema = z
  .object({ ...courseFields, archived: z.boolean({ error: 'Harus true/false' }) })
  .partial()
  .strict();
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
export type CreateClassInput = z.output<typeof createClassSchema>;
export type UpdateClassInput = z.output<typeof updateClassSchema>;
