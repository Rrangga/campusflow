import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { sendNotification } from 'web-push';
import { z } from 'zod';
import { getEnv } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { pushSubscriptions, type PushSubscriptionRow } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import { logger } from '../../lib/logger.js';

export const SUBSCRIPTION_NOT_FOUND = 'Perangkat tidak ditemukan.';
/** Batas perangkat per user; yang paling lama dihapus bila terlampaui. */
export const MAX_SUBSCRIPTIONS_PER_USER = 10;
/** Hapus subscription setelah gagal (selain 404/410) sebanyak ini berturut-turut. */
export const MAX_FAILURES = 5;
const TTL_SECONDS = 6 * 3600;

/**
 * Hanya endpoint push service browser yang dikenal (mencegah server dipakai
 * mengirim request ke URL sembarang / SSRF). Lihat DECISIONS ADR-018.
 */
const PUSH_HOST_SUFFIXES = [
  'fcm.googleapis.com', // Chrome, Edge (Chromium), Opera, Samsung Internet
  'push.services.mozilla.com', // Firefox
  'notify.windows.com', // Edge lama (WNS)
  'push.apple.com', // Safari / iOS 16.4+ (web.push.apple.com)
];

export function isAllowedPushEndpoint(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port !== '') return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

const base64url = (label: string, max: number) =>
  z
    .string({ error: `${label} wajib diisi` })
    .min(1, `${label} wajib diisi`)
    .max(max, `${label} terlalu panjang`)
    .regex(/^[A-Za-z0-9_-]+={0,2}$/, `${label} tidak valid`);

export const subscriptionSchema = z.object({
  endpoint: z
    .string({ error: 'Endpoint wajib diisi' })
    .max(1000, 'Endpoint terlalu panjang')
    .refine(isAllowedPushEndpoint, 'Endpoint push tidak didukung'),
  keys: z.object(
    { p256dh: base64url('Kunci p256dh', 200), auth: base64url('Kunci auth', 100) },
    { error: 'Kunci subscription wajib diisi' },
  ),
  expirationTime: z.number().nullable().optional(),
});
export type SubscriptionInput = z.output<typeof subscriptionSchema>;

export const unsubscribeSchema = z.object({
  endpoint: z.string({ error: 'Endpoint wajib diisi' }).min(1, 'Endpoint wajib diisi').max(1000),
});

export interface SubscriptionDto {
  id: string;
  userAgent: string | null;
  createdAt: string;
  lastSuccessAt: string | null;
}

export function toSubscriptionDto(s: PushSubscriptionRow): SubscriptionDto {
  return {
    id: s.id,
    userAgent: s.userAgent,
    createdAt: s.createdAt.toISOString(),
    lastSuccessAt: s.lastSuccessAt ? s.lastSuccessAt.toISOString() : null,
  };
}

/** Upsert berdasarkan endpoint; endpoint milik user lain dipindahkan ke user ini. */
export async function upsertSubscription(
  userId: string,
  input: SubscriptionInput,
  userAgent: string | undefined,
): Promise<PushSubscriptionRow> {
  const db = getDb();
  const ua = userAgent ? userAgent.slice(0, 300) : null;
  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      userId,
      endpoint: input.endpoint,
      p256dh: input.keys.p256dh,
      auth: input.keys.auth,
      userAgent: ua,
    })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: {
        userId,
        p256dh: input.keys.p256dh,
        auth: input.keys.auth,
        userAgent: ua,
        failureCount: 0,
      },
    })
    .returning();
  if (!row) throw new Error('upsert subscription gagal');

  // Batasi jumlah perangkat: simpan yang terbaru.
  const keep = await db
    .select({ id: pushSubscriptions.id })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(sql`${pushSubscriptions.createdAt} desc`, asc(pushSubscriptions.id))
    .limit(MAX_SUBSCRIPTIONS_PER_USER);
  await db.delete(pushSubscriptions).where(
    and(
      eq(pushSubscriptions.userId, userId),
      notInArray(
        pushSubscriptions.id,
        keep.map((k) => k.id),
      ),
    ),
  );
  return row;
}

export async function listSubscriptions(userId: string): Promise<PushSubscriptionRow[]> {
  return getDb()
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId))
    .orderBy(sql`${pushSubscriptions.createdAt} desc`);
}

export async function deleteSubscription(userId: string, id: string): Promise<void> {
  const res = await getDb()
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.id, id), eq(pushSubscriptions.userId, userId)))
    .returning({ id: pushSubscriptions.id });
  if (!res.length) throw notFound(SUBSCRIPTION_NOT_FOUND);
}

/** Hapus subscription perangkat ini (idempoten; hanya milik user sendiri). */
export async function unsubscribeEndpoint(userId: string, endpoint: string): Promise<void> {
  await getDb()
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  notificationId?: string;
}

export interface SendOptions {
  urgency?: 'normal' | 'high';
  now?: Date;
}

/** Kirim payload ke semua perangkat user. 404/410 → hapus; error lain → failure_count++ (hapus jika ≥ 5). */
export async function sendToUser(
  userId: string,
  payload: PushPayload,
  { urgency = 'normal', now = new Date() }: SendOptions = {},
): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  if (!subs.length) return { sent: 0, failed: 0 };

  const env = getEnv();
  const body = JSON.stringify(payload);
  const results = await Promise.allSettled(
    subs.map((s) =>
      sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
        TTL: TTL_SECONDS,
        urgency,
        timeout: 10_000,
        vapidDetails: {
          subject: env.VAPID_SUBJECT,
          publicKey: env.VAPID_PUBLIC_KEY,
          privateKey: env.VAPID_PRIVATE_KEY,
        },
      }),
    ),
  );

  const ok: string[] = [];
  const gone: string[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    const sub = subs[i]!;
    if (r.status === 'fulfilled') return ok.push(sub.id);
    const status = (r.reason as { statusCode?: unknown })?.statusCode;
    if (status === 404 || status === 410) gone.push(sub.id);
    else {
      failed.push(sub.id);
      logger.warn(
        { userId, subscriptionId: sub.id, status, err: (r.reason as Error)?.message },
        'push gagal dikirim',
      );
    }
  });

  if (ok.length) {
    await db
      .update(pushSubscriptions)
      .set({ lastSuccessAt: now, failureCount: 0 })
      .where(inArray(pushSubscriptions.id, ok));
  }
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  if (failed.length) {
    await db
      .update(pushSubscriptions)
      .set({ failureCount: sql`${pushSubscriptions.failureCount} + 1` })
      .where(inArray(pushSubscriptions.id, failed));
    await db
      .delete(pushSubscriptions)
      .where(
        and(inArray(pushSubscriptions.id, failed), sql`${pushSubscriptions.failureCount} >= ${MAX_FAILURES}`),
      );
  }
  return { sent: ok.length, failed: gone.length + failed.length };
}
