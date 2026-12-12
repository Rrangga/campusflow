import { z } from 'zod';

export const PRIORITIES = ['low', 'medium', 'high'] as const;
export const STATUSES = ['todo', 'doing', 'done'] as const;

const title = z
  .string({ error: 'Nama tugas wajib diisi' })
  .trim()
  .min(1, 'Nama tugas wajib diisi')
  .max(120, 'Nama tugas maksimal 120 karakter');
const course = z
  .string({ error: 'Mata kuliah wajib diisi' })
  .trim()
  .min(1, 'Mata kuliah wajib diisi')
  .max(80, 'Mata kuliah maksimal 80 karakter');
const description = z
  .string({ error: 'Deskripsi harus berupa teks' })
  .trim()
  .max(1000, 'Deskripsi maksimal 1000 karakter')
  .nullish()
  .transform((v) => (v ? v : null));

/** ISO 8601 dengan offset/zona (mis. 2026-12-10T23:59:00+07:00 atau ...Z). */
const dueAt = z
  .string({ error: 'Tanggal deadline wajib diisi' })
  .trim()
  .min(1, 'Tanggal deadline wajib diisi')
  .refine(
    (v) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(v) &&
      !Number.isNaN(Date.parse(v)),
    'Format deadline tidak valid',
  )
  .transform((v) => new Date(v));

const priority = z.enum(PRIORITIES, { error: 'Prioritas harus rendah, sedang, atau tinggi' });
const status = z.enum(STATUSES, { error: 'Status harus belum, proses, atau selesai' });

/** Validator kolom tugas, dipakai ulang oleh penugasan kelas. */
export const taskFields = { title, course, description, dueAt, priority, status };

export const createTaskSchema = z
  .object({
    title,
    course,
    description,
    dueAt,
    priority: priority.default('medium'),
    status: status.default('todo'),
  })
  .refine((v) => !(v.dueAt instanceof Date) || v.dueAt.getTime() >= Date.now() - 24 * 3_600_000, {
    path: ['dueAt'],
    message: 'Deadline sudah lewat',
  });

export const updateTaskSchema = z
  .object({
    title: title.optional(),
    course: course.optional(),
    description: description.optional(),
    dueAt: dueAt.optional(),
    priority: priority.optional(),
    status: status.optional(),
  })
  .strict();

const dateOrDateTime = z
  .string()
  .trim()
  .refine((v) => /^\d{4}-\d{2}-\d{2}/.test(v) && !Number.isNaN(Date.parse(v)), 'Tanggal tidak valid');

export const listTasksQuery = z.object({
  status: z
    .enum(['todo', 'doing', 'done', 'active', 'overdue', 'all'], { error: 'Filter status tidak dikenal' })
    .optional(),
  q: z.string().trim().max(100, 'Kata kunci terlalu panjang').optional(),
  from: dateOrDateTime.optional(),
  to: dateOrDateTime.optional(),
});

export type CreateTaskInput = z.output<typeof createTaskSchema>;
export type UpdateTaskInput = z.output<typeof updateTaskSchema>;
export type ListTasksQuery = z.output<typeof listTasksQuery>;
