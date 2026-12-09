import { and, eq, inArray, ne } from 'drizzle-orm';
import { getDb } from '../../db/client.js';
import { users, type User } from '../../db/schema.js';

/** Jadikan admin semua user yang email-nya ada di ADMIN_EMAILS (tidak menurunkan admin lain). */
export async function applyAdminEmails(emails: readonly string[]): Promise<string[]> {
  if (!emails.length) return [];
  const rows = await getDb()
    .update(users)
    .set({ role: 'admin' })
    .where(and(inArray(users.email, [...emails]), ne(users.role, 'admin')))
    .returning({ email: users.email });
  return rows.map((r) => r.email);
}

/** Ubah peran user berdasarkan email (dipakai CLI). Mengembalikan user, atau undefined jika tidak ada. */
export async function setRoleByEmail(email: string, role: User['role']): Promise<User | undefined> {
  const [u] = await getDb()
    .update(users)
    .set({ role })
    .where(eq(users.email, email.trim().toLowerCase()))
    .returning();
  return u;
}
