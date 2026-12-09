import { and, count, desc, eq, isNull, lt, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { notifications, type Notification } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';

export const NOTIFICATION_NOT_FOUND = 'Notifikasi tidak ditemukan.';

export const listNotificationsQuery = z.object({
  unread: z
    .enum(['true', 'false'], { error: 'Nilai unread harus true atau false' })
    .optional()
    .transform((v) => v === 'true'),
  limit: z.coerce
    .number({ error: 'Limit harus angka' })
    .int('Limit harus bilangan bulat')
    .min(1, 'Limit minimal 1')
    .max(50, 'Limit maksimal 50')
    .default(20),
  before: z.iso
    .datetime({ offset: true, error: 'Parameter before harus waktu ISO' })
    .transform((v) => new Date(v))
    .optional(),
});
export type ListNotificationsQuery = z.output<typeof listNotificationsQuery>;

export interface NotificationDto {
  id: string;
  kind: Notification['kind'];
  title: string;
  body: string | null;
  url: string | null;
  taskId: string | null;
  readAt: string | null;
  createdAt: string;
}

export function toNotificationDto(n: Notification): NotificationDto {
  return {
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    url: n.url,
    taskId: n.taskId,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  };
}

export async function unreadCount(userId: string): Promise<number> {
  const [row] = await getDb()
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

export async function listNotifications(
  userId: string,
  q: ListNotificationsQuery,
): Promise<{ items: NotificationDto[]; unreadCount: number }> {
  const conds: SQL[] = [eq(notifications.userId, userId)];
  if (q.unread) conds.push(isNull(notifications.readAt));
  if (q.before) conds.push(lt(notifications.createdAt, q.before));
  const rows = await getDb()
    .select()
    .from(notifications)
    .where(and(...conds))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(q.limit);
  return { items: rows.map(toNotificationDto), unreadCount: await unreadCount(userId) };
}

export async function markRead(userId: string, id: string, now = new Date()): Promise<void> {
  const db = getDb();
  const res = await db
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  if (res.length) return;
  // Sudah dibaca → tetap sukses (idempoten); bukan milik user → 404.
  const [exists] = await db
    .select({ id: notifications.id })
    .from(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.userId, userId)));
  if (!exists) throw notFound(NOTIFICATION_NOT_FOUND);
}

export async function markAllRead(userId: string, now = new Date()): Promise<number> {
  const res = await getDb()
    .update(notifications)
    .set({ readAt: now })
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)))
    .returning({ id: notifications.id });
  return res.length;
}
