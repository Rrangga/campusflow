import { and, eq, ne } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { userIdentities, users, type User } from '../../db/schema.js';
import { AppError, conflict, validationError } from '../../lib/errors.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import { clearSessionCookie } from '../auth/cookies.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import {
  classGroupField,
  facultyField,
  IDENTITY_PASSWORD_MESSAGE,
  isIdentityPassword,
  nameField,
  nimField,
  passwordField,
  semesterField,
  studyProgramField,
  universityField,
} from '../auth/schemas.js';
import { isUniqueViolation } from '../auth/service.js';
import { deleteUserSessions } from '../auth/session.js';
import { releaseOwnedClasses } from '../classes/service.js';
import { toPublicUser } from './serialize.js';

const NIM_TAKEN_MESSAGE = 'NIM ini sudah dipakai akun lain';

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

const onboardingSchema = z
  .object({
    name: nameField.optional(),
    nim: z.preprocess((v) => (v === '' || v === null ? undefined : v), nimField.optional()),
    studyProgram: studyProgramField.optional(),
    university: universityField.optional(),
  })
  .strict();

const changePasswordSchema = z.object({
  currentPassword: z
    .string({ error: 'Password saat ini wajib diisi' })
    .min(1, 'Password saat ini wajib diisi')
    .max(128),
  newPassword: passwordField,
});
/** Akun Google tanpa password: membuat password pertama. */
const firstPasswordSchema = z.object({ newPassword: passwordField });

const deleteSchema = z.object({
  password: z.string({ error: 'Password wajib diisi' }).min(1, 'Password wajib diisi').max(128),
});
const deleteByEmailSchema = z.object({
  confirmEmail: z
    .string({ error: 'Ketik email akunmu' })
    .trim()
    .toLowerCase()
    .min(1, 'Ketik email akunmu')
    .max(254),
});

async function updateUser(id: string, patch: Partial<User>): Promise<User> {
  const [u] = await getDb().update(users).set(patch).where(eq(users.id, id)).returning();
  return u as User;
}

const definedOnly = (input: Partial<User>): Partial<User> =>
  Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));

async function updateProfile(user: User, input: Partial<User>): Promise<User> {
  const patch = definedOnly(input);
  if (!Object.keys(patch).length) return user;
  if (patch.nim && patch.nim !== user.nim) {
    const [taken] = await getDb()
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.nim, patch.nim), ne(users.id, user.id)))
      .limit(1);
    if (taken) throw new AppError(409, 'CONFLICT', NIM_TAKEN_MESSAGE, { nim: NIM_TAKEN_MESSAGE });
  }
  try {
    return await updateUser(user.id, patch);
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(NIM_TAKEN_MESSAGE);
    throw err;
  }
}

export function usersRouter(): Router {
  const router = Router();
  router.use('/me', requireAuth);

  router.patch('/me', async (req, res) => {
    const input = parseOrThrow(profileSchema, req.body);
    res.json({ user: toPublicUser(await updateProfile(currentUser(req), input)) });
  });

  // Sekali per akun; kolom yang dikosongkan tidak menimpa data yang sudah ada.
  router.post('/me/onboarding', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(onboardingSchema, req.body ?? {});
    const filled = Object.fromEntries(Object.entries(input).filter(([, v]) => v));
    const onboardedAt = user.onboardedAt ?? new Date();
    res.json({ user: toPublicUser(await updateProfile(user, { ...filled, onboardedAt })) });
  });

  router.get('/me/identities', async (req, res) => {
    const items = await getDb()
      .select({ provider: userIdentities.provider, email: userIdentities.email })
      .from(userIdentities)
      .where(eq(userIdentities.userId, currentUser(req).id));
    res.json({ items });
  });

  router.delete('/me/identities/google', async (req, res) => {
    const user = currentUser(req);
    if (!user.passwordHash)
      throw conflict('Buat password dulu sebelum melepas Google, supaya kamu tetap bisa masuk.');
    await getDb()
      .delete(userIdentities)
      .where(and(eq(userIdentities.userId, user.id), eq(userIdentities.provider, 'google')));
    res.status(204).end();
  });

  router.patch('/me/settings', async (req, res) => {
    const user = currentUser(req);
    const input = parseOrThrow(settingsSchema, req.body);
    const patch = definedOnly(input);
    const updated = Object.keys(patch).length ? await updateUser(user.id, patch) : user;
    res.json({ user: toPublicUser(updated) });
  });

  router.post('/me/password', async (req, res) => {
    const user = currentUser(req);
    let newPassword: string;
    if (user.passwordHash) {
      const input = parseOrThrow(changePasswordSchema, req.body);
      if (!(await verifyPassword(user.passwordHash, input.currentPassword)))
        throw validationError({ currentPassword: 'Password saat ini salah' });
      ({ newPassword } = input);
    } else ({ newPassword } = parseOrThrow(firstPasswordSchema, req.body));
    if (isIdentityPassword(newPassword, user))
      throw validationError({ newPassword: IDENTITY_PASSWORD_MESSAGE });
    await updateUser(user.id, { passwordHash: await hashPassword(newPassword) });
    await deleteUserSessions(user.id, req.sessionId);
    res.status(204).end();
  });

  router.delete('/me', async (req, res) => {
    const user = currentUser(req);
    if (user.passwordHash) {
      const { password } = parseOrThrow(deleteSchema, req.body);
      if (!(await verifyPassword(user.passwordHash, password)))
        throw validationError({ password: 'Password salah' });
    } else {
      const { confirmEmail } = parseOrThrow(deleteByEmailSchema, req.body);
      if (confirmEmail !== user.email) throw validationError({ confirmEmail: 'Email tidak sama' });
    }
    await getDb().transaction(async (tx) => {
      await releaseOwnedClasses(tx, user.id);
      await tx.delete(users).where(eq(users.id, user.id));
    });
    clearSessionCookie(res);
    res.status(204).end();
  });

  return router;
}
