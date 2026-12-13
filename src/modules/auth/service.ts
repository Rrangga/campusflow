import { eq, or } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { users, userSelect, type User } from '../../db/schema.js';
import { AppError, conflict } from '../../lib/errors.js';
import { dummyVerify, hashPassword, verifyPassword } from './password.js';
import type { LoginInput, RegisterInput } from './schemas.js';

export const DUPLICATE_MESSAGE = 'Email atau NIM sudah terdaftar';
export const INVALID_CREDENTIALS_MESSAGE = 'Email/NIM atau password salah';
export const ACCOUNT_DISABLED_MESSAGE = 'Akun dinonaktifkan. Hubungi pengelola CampusFlow.';

export function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

export async function registerUser(
  input: RegisterInput,
  timezone: string,
  adminEmails: readonly string[] = [],
): Promise<User> {
  const db = getDb();
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(or(eq(users.email, input.email), input.nim ? eq(users.nim, input.nim) : undefined))
    .limit(1);
  if (existing) throw conflict(DUPLICATE_MESSAGE);

  const passwordHash = await hashPassword(input.password);
  try {
    const [user] = await db
      .insert(users)
      .values({
        name: input.name,
        nim: input.nim,
        email: input.email,
        passwordHash,
        studyProgram: input.studyProgram,
        semester: input.semester,
        classGroup: input.classGroup,
        role: adminEmails.includes(input.email) ? 'admin' : 'student',
        timezone,
      })
      .returning();
    return user as User;
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict(DUPLICATE_MESSAGE);
    throw err;
  }
}

export async function findUserByIdentifier(identifier: string): Promise<User | undefined> {
  const id = identifier.trim();
  const cond = id.includes('@') ? eq(users.email, id.toLowerCase()) : eq(users.nim, id);
  const [user] = await getDb().select(userSelect).from(users).where(cond).limit(1);
  return user;
}

export async function authenticate(input: LoginInput): Promise<User> {
  const user = await findUserByIdentifier(input.identifier);
  const ok = user
    ? await verifyPassword(user.passwordHash, input.password)
    : await dummyVerify(input.password);
  if (!user || !ok) throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
  if (!user.isActive) throw new AppError(403, 'ACCOUNT_DISABLED', ACCOUNT_DISABLED_MESSAGE);
  return user;
}
