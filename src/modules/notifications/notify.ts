import type { Logger } from 'pino';
import type { DbLike } from '../../db/client.js';
import { notifications, type Notification } from '../../db/schema.js';
import { logger as defaultLogger } from '../../lib/logger.js';
import { clip } from '../../lib/text.js';
import { deliverNotifications } from './scheduler.js';

export type NewNotification = typeof notifications.$inferInsert;

/** Simpan notifikasi in-app; baris dengan dedupe_key yang sudah ada dilewati. */
export async function insertNotifications(db: DbLike, rows: NewNotification[]): Promise<Notification[]> {
  if (!rows.length) return [];
  return db
    .insert(notifications)
    .values(
      rows.map((r) => ({
        ...r,
        title: clip(r.title, 120),
        body: r.body ? clip(r.body, 300) : null,
      })),
    )
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning();
}

/** Kirim push setelah commit; tidak menahan respons API. Promise-nya hanya ditunggu di test. */
export function pushInBackground(rows: Notification[], log: Logger = defaultLogger): Promise<number> {
  if (!rows.length) return Promise.resolve(0);
  return deliverNotifications(rows, log).catch((err: unknown) => {
    log.error({ err }, 'gagal mengirim push');
    return 0;
  });
}
