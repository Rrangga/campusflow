import { z } from 'zod';
import { optText, reqText } from '../../lib/fields.js';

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

export type CreateClassInput = z.output<typeof createClassSchema>;
export type UpdateClassInput = z.output<typeof updateClassSchema>;
