import { and, eq, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { users, type User } from '../../db/schema.js';
import { conflict, validationError } from '../../lib/errors.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { clearSessionCookie } from '../auth/cookies.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  classGroupField,
  facultyField,
  nameField,
  nimField,
  passwordField,
  semesterField,
  studyProgramField,
  universityField,
} from '../auth/schemas.js';
import { DUPLICATE_MESSAGE, isUniqueViolation } from '../auth/service.js';
import { deleteUserSessions } from '../auth/session.js';
import { syncAssignmentsSafely } from '../assignments/service.js';
import { toPublicUser } from './serialize.js';

const profileSchema = z
  .object({
    name: nameField.optional(),
    nim: nimField.optional(),
    studyProgram: studyProgramField.optional(),
    faculty: facultyField.optional(),
    university: universityField.optional(),
    semester: semesterField.optional(),
    classGroup: classGroupField.optional(),
  })
  .strict();

const settingsSchema = z
  .object({
    notify24h: z.boolean({ error: 'Harus true/false' }).optional(),
    notify3h: z.boolean({ error: 'Harus true/false' }).optional(),
    notifyDailyDigest: z.boolean({ error: 'Harus true/false' }).optional(),
  })
  .strict();

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ error: 'Password saat ini wajib diisi' })
    .min(1, 'Password saat ini wajib diisi')
    .max(128),
  newPassword: passwordField,
});

const deleteSchema = z.object({
  password: z.string({ error: 'Password wajib diisi' }).min(1, 'Password wajib diisi').max(128),
});

async function updateUser(id: string, patch: Partial<User>): Promise<User> {
  const [u] = await getDb().update(users).set(patch).where(eq(users.id, id)).returning();
  return u as User;
}

export function usersRouter(): Router {
  const router = Router();
  router.use('/me', requireAuth);

  router.patch('/me', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(profileSchema, req.body);
    const patch = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined),
    ) as Partial<User>;
    if (patch.nim && patch.nim !== user.nim) {
      const [taken] = await getDb()
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.nim, patch.nim), ne(users.id, user.id)))
        .limit(1);
      if (taken) throw conflict(DUPLICATE_MESSAGE);
    }
    if (!Object.keys(patch).length) return void res.json({ user: toPublicUser(user) });
    let updated: User;
    try {
      updated = await updateUser(user.id, patch);
    } catch (err) {
      if (isUniqueViolation(err)) throw conflict(DUPLICATE_MESSAGE);
      throw err;
    }
    // Pindah kelas/prodi → ikut menerima penugasan yang cocok (tugas lama tidak dihapus).
    if (updated.classGroup !== user.classGroup || updated.studyProgram !== user.studyProgram) {
      await syncAssignmentsSafely(updated.id, req.log);
    }
    res.json({ user: toPublicUser(updated) });
  });

  router.patch('/me/settings', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(settingsSchema, req.body);
    const patch = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined),
    ) as Partial<User>;
    const updated = Object.keys(patch).length ? await updateUser(user.id, patch) : user;
    res.json({ user: toPublicUser(updated) });
  });

  router.post('/me/password', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(changePasswordSchema, req.body);
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw validationError({ currentPassword: 'Password saat ini salah' });
    }
    const np = input.newPassword.trim().toLowerCase();
    if (np === user.email || np === user.nim) {
      throw validationError({ newPassword: 'Password tidak boleh sama dengan email atau NIM' });
    }
    await updateUser(user.id, { passwordHash: await hashPassword(input.newPassword) });
    await deleteUserSessions(user.id, req.sessionId);
    res.status(204).end();
  });

  router.delete('/me', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(deleteSchema, req.body);
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      throw validationError({ password: 'Password salah' });
    }
    await getDb().delete(users).where(eq(users.id, user.id));
    clearSessionCookie(res);
    res.status(204).end();
  });

  return router;
}
