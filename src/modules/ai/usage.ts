/** Kuota poin harian per user dan pagar anggaran bulanan seluruh aplikasi (tanggal WIB). */
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { aiAppUsage, aiUsage } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { addDays, localDateString, startOfLocalDate } from '../../lib/time.js';
import type { ModeConfig } from './config.js';
import { costMicroUsd, type TokenUsage } from './pricing.js';

const usageKey = (userId: string, day: string) => and(eq(aiUsage.userId, userId), eq(aiUsage.day, day));

/** Ambil `cost` poin secara atomik (aman untuk permintaan bersamaan). Mengembalikan sisa poin. */
export async function spendPoints(userId: string, day: string, cost: number, limit: number): Promise<number> {
  const [row] =
    cost <= limit
      ? await getDb()
          .insert(aiUsage)
          .values({ userId, day, points: cost })
          .onConflictDoUpdate({
            target: [aiUsage.userId, aiUsage.day],
            set: { points: sql`${aiUsage.points} + ${cost}` },
            setWhere: sql`${aiUsage.points} + ${cost} <= ${limit}`,
          })
          .returning({ points: aiUsage.points })
      : [];
  if (row) return limit - row.points;
  const left = limit - (await usedPoints(userId, day));
  throw new AppError(
    429,
    'AI_QUOTA',
    left > 0
      ? `Sisa kuota AI hari ini ${left} poin, kurang untuk mode Teliti. Pakai mode Cepat atau tunggu reset pukul 00.00 WIB.`
      : 'Kuota AI hari ini habis, reset pukul 00.00 WIB.',
  );
}

export async function refundPoints(userId: string, day: string, cost: number): Promise<void> {
  await getDb()
    .update(aiUsage)
    .set({ points: sql`greatest(${aiUsage.points} - ${cost}, 0)` })
    .where(usageKey(userId, day));
}

export async function recordUsage(
  userId: string,
  day: string,
  { model, free }: Pick<ModeConfig, 'model' | 'free'>,
  usage: TokenUsage,
): Promise<void> {
  await getDb()
    .update(aiUsage)
    .set({
      inputTokens: sql`${aiUsage.inputTokens} + ${usage.input}`,
      outputTokens: sql`${aiUsage.outputTokens} + ${usage.output}`,
      costMicroUsd: sql`${aiUsage.costMicroUsd} + ${free ? 0 : costMicroUsd(model, usage)}`,
    })
    .where(usageKey(userId, day));
}

/**
 * Ambil satu jatah harian aplikasi untuk penyedia gratis; false bila sudah habis. Permintaan yang gagal
 * tetap dihitung, karena penyedia biasanya juga menghitungnya.
 */
export async function reserveAppRequest(config: ModeConfig, day: string): Promise<boolean> {
  if (!config.free) return true;
  const providerKey = `${config.baseUrl || config.provider}|${config.model}`.slice(0, 200);
  const rows = await getDb()
    .insert(aiAppUsage)
    .values({ providerKey, day, requests: 1 })
    .onConflictDoUpdate({
      target: [aiAppUsage.providerKey, aiAppUsage.day],
      set: { requests: sql`${aiAppUsage.requests} + 1` },
      setWhere: sql`${aiAppUsage.requests} < ${config.appDailyRequests}`,
    })
    .returning({ requests: aiAppUsage.requests });
  return rows.length > 0;
}

async function usedPoints(userId: string, day: string): Promise<number> {
  const [row] = await getDb().select({ points: aiUsage.points }).from(aiUsage).where(usageKey(userId, day));
  return row?.points ?? 0;
}

export async function quota(userId: string, limit: number, now = new Date()) {
  const day = localDateString(now);
  return {
    usedPoints: await usedPoints(userId, day),
    limitPoints: limit,
    resetAt: startOfLocalDate(addDays(day, 1)).toISOString(),
  };
}

let warnedMonth = '';

/** Tolak bila total biaya bulan berjalan mencapai anggaran; peringatan log sekali per bulan di 80%. */
export async function assertBudget(env: Env, day: string, logger: Logger): Promise<void> {
  const month = day.slice(0, 7);
  const [row] = await getDb()
    .select({ total: sql<string>`coalesce(sum(${aiUsage.costMicroUsd}), 0)` })
    .from(aiUsage)
    .where(gte(aiUsage.day, `${month}-01`));
  const spentUsd = Number(row?.total ?? 0) / 1e6;
  const budgetUsd = env.AI_MONTHLY_BUDGET_USD;
  if (spentUsd >= budgetUsd) {
    logger.warn({ spentUsd, budgetUsd }, 'anggaran AI bulan ini habis');
    throw new AppError(503, 'AI_BUDGET', 'Asisten AI istirahat sampai bulan depan.');
  }
  if (spentUsd >= budgetUsd * 0.8 && warnedMonth !== month) {
    warnedMonth = month;
    logger.warn({ spentUsd, budgetUsd }, 'anggaran AI bulan ini sudah terpakai 80%');
  }
}
