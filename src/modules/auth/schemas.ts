import { z } from 'zod';

const optionalText = (max: number, label: string) =>
  z
    .string({ error: `${label} harus berupa teks` })
    .trim()
    .max(max, `${label} maksimal ${max} karakter`)
    .nullish()
    .transform((v) => (v ? v : null));

export const nameField = z
  .string({ error: 'Nama wajib diisi' })
  .trim()
  .min(1, 'Nama wajib diisi')
  .max(100, 'Nama maksimal 100 karakter');

export const nimField = z
  .string({ error: 'NIM wajib diisi' })
  .trim()
  .min(1, 'NIM wajib diisi')
  .regex(/^\d{6,20}$/, 'NIM harus berupa 6–20 digit angka');

export const emailField = z
  .string({ error: 'Email wajib diisi' })
  .trim()
  .toLowerCase()
  .min(1, 'Email wajib diisi')
  .max(254, 'Email terlalu panjang')
  .pipe(z.email({ error: 'Format email tidak valid' }));

export const passwordField = z
  .string({ error: 'Password wajib diisi' })
  .min(8, 'Password minimal 8 karakter')
  .max(128, 'Password maksimal 128 karakter');

export const semesterField = z
  .union([z.number(), z.string().trim()], { error: 'Semester harus angka 1–14' })
  .nullish()
  .transform((v, ctx) => {
    if (v === null || v === undefined || v === '') return null;
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 14) {
      ctx.addIssue({ code: 'custom', message: 'Semester harus angka 1–14' });
      return z.NEVER;
    }
    return n;
  });

export const studyProgramField = optionalText(100, 'Program studi');

/** Kelas mahasiswa (mis. IF-5A): disimpan uppercase, spasi dirapikan. */
export const classGroupField = z
  .string({ error: 'Kelas harus berupa teks' })
  .trim()
  .max(30, 'Kelas maksimal 30 karakter')
  .regex(
    /^[\p{L}\p{N} ._/-]*$/u,
    'Kelas hanya boleh berisi huruf, angka, spasi, titik, garis miring, atau tanda hubung',
  )
  .nullish()
  .transform((v) => (v ? v.replace(/\s+/g, ' ').toUpperCase() : null));
export const facultyField = optionalText(100, 'Fakultas');
export const universityField = optionalText(150, 'Universitas');

export const IDENTITY_PASSWORD_MESSAGE = 'Password tidak boleh sama dengan email atau NIM';
export const isIdentityPassword = (password: string, u: { email: string; nim: string | null }): boolean =>
  [u.email, u.nim].includes(password.trim().toLowerCase());

export const registerSchema = z
  .object({
    name: nameField,
    /** Opsional; wajib baru saat membuat atau bergabung ke kelas. */
    nim: z.preprocess((v) => (v === '' || v === null ? undefined : v), nimField.optional()),
    email: emailField,
    password: passwordField,
    studyProgram: studyProgramField,
    semester: semesterField,
    classGroup: classGroupField,
  })
  .superRefine((v, ctx) => {
    // Zod 4 tetap menjalankan refine walau kolom lain gagal: jaga tipe.
    if (typeof v.password !== 'string') return;
    if (isIdentityPassword(v.password, { email: v.email, nim: v.nim ?? null })) {
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: IDENTITY_PASSWORD_MESSAGE,
      });
    }
  });

const identifierField = z
  .string({ error: 'Email atau NIM wajib diisi' })
  .trim()
  .min(1, 'Email atau NIM wajib diisi')
  .max(254, 'Email atau NIM terlalu panjang');

export const forgotSchema = z.object({ identifier: identifierField });

export const resetSchema = z.object({
  token: z
    .string({ error: 'Tautan tidak valid' })
    .min(1, 'Tautan tidak valid')
    .max(200, 'Tautan tidak valid'),
  password: passwordField,
});

export const loginSchema = z.object({
  identifier: identifierField,
  password: z
    .string({ error: 'Password wajib diisi' })
    .min(1, 'Password wajib diisi')
    .max(128, 'Password terlalu panjang'),
});

export type RegisterInput = z.output<typeof registerSchema>;
export type LoginInput = z.output<typeof loginSchema>;
