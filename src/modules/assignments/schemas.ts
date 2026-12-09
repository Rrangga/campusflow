import { z } from 'zod';
import { classGroupField } from '../auth/schemas.js';
import { taskFields } from '../tasks/schemas.js';

const classGroupValue = classGroupField.pipe(
  z.string({ error: 'Kelas wajib dipilih' }).min(1, 'Kelas wajib dipilih'),
);

export const targetSchema = z.discriminatedUnion(
  'type',
  [
    z.object({ type: z.literal('all') }),
    z.object({ type: z.literal('class_group'), value: classGroupValue }),
    z.object({
      type: z.literal('study_program'),
      value: z
        .string({ error: 'Program studi wajib dipilih' })
        .trim()
        .min(1, 'Program studi wajib dipilih')
        .max(100, 'Program studi maksimal 100 karakter'),
    }),
    z.object({
      type: z.literal('users'),
      userIds: z
        .array(z.uuid({ error: 'ID mahasiswa tidak valid' }), { error: 'Pilih minimal satu mahasiswa' })
        .min(1, 'Pilih minimal satu mahasiswa')
        .max(1000, 'Maksimal 1000 mahasiswa sekaligus')
        .transform((ids) => [...new Set(ids.map((id) => id.toLowerCase()))]),
    }),
  ],
  { error: 'Target harus semua, kelas, program studi, atau mahasiswa terpilih' },
);
export type TargetInput = z.output<typeof targetSchema>;

export const previewSchema = z.object({ target: targetSchema });

const futureDueAt = taskFields.dueAt.refine(
  (d) => !(d instanceof Date) || d.getTime() > Date.now(),
  'Deadline harus di masa depan',
);

export const createAssignmentSchema = z.object({
  title: taskFields.title,
  course: taskFields.course,
  description: taskFields.description,
  dueAt: futureDueAt,
  priority: taskFields.priority.default('medium'),
  target: targetSchema,
});
export type CreateAssignmentInput = z.output<typeof createAssignmentSchema>;

/** Edit konten saja; target tidak bisa diubah. */
export const updateAssignmentSchema = z
  .object({
    title: taskFields.title.optional(),
    course: taskFields.course.optional(),
    description: taskFields.description.optional(),
    dueAt: taskFields.dueAt.optional(),
    priority: taskFields.priority.optional(),
  })
  .strict();
export type UpdateAssignmentInput = z.output<typeof updateAssignmentSchema>;
