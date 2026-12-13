import { and, eq, gt, lt, lte, ne, or, sql } from 'drizzle-orm';
import { schedule, type ScheduledTask } from 'node-cron';
import type { Logger } from 'pino';
import { getDb } from '../../db/client.js';
import { notifications, tasks, users, type Notification } from '../../db/schema.js';
import { clip } from '../../lib/text.js';
import { DAY_MS, HOUR_MS, addDays, formatDueShort, localDateString } from '../../lib/time.js';
import { cleanupExpiredResets } from '../auth/reset.js';
import { cleanupExpiredSessions } from '../auth/session.js';
import { sendToUser } from './push.js';

export const SCHEDULER_TZ = 'Asia/Jakarta';
/** Notifikasi in-app lebih tua dari ini dihapus saat job pembersihan harian. */
export const NOTIFICATION_RETENTION_DAYS = 90;
const SEND_CONCURRENCY = 5;

type ReminderKind = 'reminder_24h' | 'reminder_3h';

/** Tanggal kalender (YYYY-MM-DD) pada zona waktu tertentu. */
function localDateKey(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Judul H-1: "hari ini" bila jatuh tempo pada tanggal yang sama dengan sekarang (zona waktu user), selain itu "besok". */
export function reminder24hTitle(taskTitle: string, dueAt: Date, now: Date, timeZone: string): string {
  const sameDay = localDateKey(dueAt, timeZone) === localDateKey(now, timeZone);
  return `${sameDay ? 'Deadline hari ini' : 'Deadline besok'}: ${taskTitle}`;
}

export function reminderDedupeKey(kind: string, taskId: string, dueAt: Date): string {
  return `${kind}:${taskId}:${Math.floor(dueAt.getTime() / 1000)}`;
}

/** Jalankan fn untuk setiap item dengan paralelisme terbatas. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!);
  });
  await Promise.all(workers);
}

/** Kirim push untuk notifikasi yang baru saja ter-insert, lalu catat jumlah perangkat sukses. */
/** Notifikasi dengan tag sama saling menggantikan di perangkat; kejadian kelas yang berbeda tidak boleh. */
function pushTag(n: Notification): string {
  if (n.taskId) return `task-${n.taskId}`;
  return n.kind.startsWith('class_') ? n.dedupeKey : n.kind;
}

export async function deliverNotifications(rows: Notification[], logger?: Logger): Promise<number> {
  let sent = 0;
  await eachLimit(rows, SEND_CONCURRENCY, async (n) => {
    try {
      const r = await sendToUser(
        n.userId,
        {
          title: n.title,
          body: n.body ?? '',
          url: n.url ?? '/#dashboard',
          tag: pushTag(n),
          notificationId: n.id,
        },
        { urgency: n.kind === 'reminder_3h' ? 'high' : 'normal' },
      );
      sent += r.sent;
      if (r.sent) {
        await getDb().update(notifications).set({ pushSentCount: r.sent }).where(eq(notifications.id, n.id));
      }
    } catch (err) {
      logger?.error({ err, notificationId: n.id }, 'gagal mengirim push');
    }
  });
  return sent;
}

export interface JobResult {
  created: number;
  pushed: number;
}

/**
 * Job reminder (tiap 5 menit). Satu query untuk semua user:
 * - reminder_24h: due_at ∈ (now+3h, now+24h], user notify_24h
 * - reminder_3h:  due_at ∈ (now, now+3h], user notify_3h
 * Dedupe lewat dedupe_key unik (ON CONFLICT DO NOTHING); deadline yang diubah → key baru.
 */
export async function runReminderJob(now = new Date(), logger?: Logger): Promise<JobResult> {
  const db = getDb();
  const in3h = new Date(now.getTime() + 3 * HOUR_MS);
  const in24h = new Date(now.getTime() + 24 * HOUR_MS);
  const candidates = await db
    .select({
      id: tasks.id,
      userId: tasks.userId,
      title: tasks.title,
      course: tasks.course,
      dueAt: tasks.dueAt,
      timezone: users.timezone,
    })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.userId))
    .where(
      and(
        ne(tasks.status, 'done'),
        gt(tasks.dueAt, now),
        lte(tasks.dueAt, in24h),
        or(
          and(eq(users.notify24h, true), gt(tasks.dueAt, in3h)),
          and(eq(users.notify3h, true), lte(tasks.dueAt, in3h)),
        ),
      ),
    );
  if (!candidates.length) return { created: 0, pushed: 0 };

  const values = candidates.map((t) => {
    const kind: ReminderKind = t.dueAt.getTime() > in3h.getTime() ? 'reminder_24h' : 'reminder_3h';
    const title =
      kind === 'reminder_24h'
        ? reminder24hTitle(t.title, t.dueAt, now, t.timezone)
        : `3 jam lagi: ${t.title}`;
    return {
      userId: t.userId,
      taskId: t.id,
      kind,
      dueAtSnapshot: t.dueAt,
      dedupeKey: reminderDedupeKey(kind, t.id, t.dueAt),
      title: clip(title, 120),
      body: clip(`${t.course} · ${formatDueShort(t.dueAt, t.timezone)}`, 300),
      url: `/#tasks?focus=${t.id}`,
    };
  });
  const inserted = await db
    .insert(notifications)
    .values(values)
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning();
  const pushed = await deliverNotifications(inserted, logger);
  return { created: inserted.length, pushed };
}

/**
 * Digest harian (07:00 WIB): user dengan notify_daily_digest yang punya tugas belum selesai
 * dengan deadline hari ini/besok (hari lokal user). Satu digest per user per tanggal.
 */
export async function runDailyDigest(now = new Date(), logger?: Logger): Promise<JobResult> {
  const db = getDb();
  // Jendela kasar lalu disaring per timezone user.
  const rows = await db
    .select({
      userId: tasks.userId,
      title: tasks.title,
      dueAt: tasks.dueAt,
      timezone: users.timezone,
    })
    .from(tasks)
    .innerJoin(users, eq(users.id, tasks.userId))
    .where(
      and(
        eq(users.notifyDailyDigest, true),
        ne(tasks.status, 'done'),
        gt(tasks.dueAt, new Date(now.getTime() - 2 * DAY_MS)),
        lt(tasks.dueAt, new Date(now.getTime() + 3 * DAY_MS)),
      ),
    )
    .orderBy(tasks.dueAt);

  const perUser = new Map<string, { tz: string; today: string[]; tomorrow: string[] }>();
  for (const r of rows) {
    const today = localDateString(now, r.timezone);
    const day = localDateString(r.dueAt, r.timezone);
    const bucket = day === today ? 'today' : day === addDays(today, 1) ? 'tomorrow' : null;
    if (!bucket) continue;
    const entry = perUser.get(r.userId) ?? { tz: r.timezone, today: [], tomorrow: [] };
    entry[bucket].push(r.title);
    perUser.set(r.userId, entry);
  }
  if (!perUser.size) return { created: 0, pushed: 0 };

  const values = [...perUser.entries()].map(([userId, e]) => {
    const names = [...e.today, ...e.tomorrow];
    const shown = names.slice(0, 3).join(', ');
    const rest = names.length > 3 ? `, +${names.length - 3} lainnya` : '';
    return {
      userId,
      kind: 'daily_digest' as const,
      dedupeKey: `daily_digest:${userId}:${localDateString(now, e.tz)}`,
      title: `Hari ini: ${e.today.length} tugas, besok: ${e.tomorrow.length} tugas`,
      body: clip(`${shown}${rest}`, 300),
      url: '/#tasks',
    };
  });
  const inserted = await db
    .insert(notifications)
    .values(values)
    .onConflictDoNothing({ target: notifications.dedupeKey })
    .returning();
  const pushed = await deliverNotifications(inserted, logger);
  return { created: inserted.length, pushed };
}

/** Pembersihan harian (03:00 WIB): sesi & tautan reset kedaluwarsa + notifikasi lama. */
export async function runCleanup(now = new Date()): Promise<{ sessions: number; notifications: number }> {
  const sessionsRemoved = await cleanupExpiredSessions(now);
  await cleanupExpiredResets(now);
  const cutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * DAY_MS);
  const old = await getDb()
    .delete(notifications)
    .where(lt(notifications.createdAt, cutoff))
    .returning({ id: notifications.id });
  return { sessions: sessionsRemoved, notifications: old.length };
}

/** Mulai cron in-process (hanya 1 replika app; lihat ADR-005). */
export function startScheduler(logger: Logger): ScheduledTask[] {
  const wrap = (name: string, job: () => Promise<unknown>) => async () => {
    const started = Date.now();
    try {
      const result = await job();
      logger.info({ job: name, result, ms: Date.now() - started }, 'scheduler job selesai');
    } catch (err) {
      logger.error({ err, job: name }, 'scheduler job gagal');
    }
  };
  const opts = (name: string) => ({ timezone: SCHEDULER_TZ, name, noOverlap: true });
  const jobs = [
    schedule(
      '*/5 * * * *',
      wrap('reminders', () => runReminderJob(new Date(), logger)),
      opts('reminders'),
    ),
    schedule(
      '0 7 * * *',
      wrap('daily-digest', () => runDailyDigest(new Date(), logger)),
      opts('daily-digest'),
    ),
    schedule(
      '0 3 * * *',
      wrap('cleanup', () => runCleanup()),
      opts('cleanup'),
    ),
  ];
  logger.info({ tz: SCHEDULER_TZ }, 'scheduler aktif');
  return jobs;
}

/** Dipakai di test: ambil notifikasi milik user (terbaru dulu). */
export async function notificationsOf(userId: string): Promise<Notification[]> {
  return getDb()
    .select()
    .from(notifications)
    .where(eq(notifications.userId, userId))
    .orderBy(sql`${notifications.createdAt} desc`);
}
