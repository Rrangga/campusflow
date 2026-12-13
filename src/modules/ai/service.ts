import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import type { Logger } from 'pino';
import { z } from 'zod';
import type { Env } from '../../config/env.js';
import { getDb } from '../../db/client.js';
import { aiConversations, aiMessages, type Task, type User } from '../../db/schema.js';
import { AppError } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';
import { localDateString } from '../../lib/time.js';
import { getTask, TASK_NOT_FOUND } from '../tasks/service.js';
import { aiConfig, type AiMode, type ModeConfig } from './config.js';
import { buildContext, redactIdentity } from './context.js';
import { requireConversation, type Conversation } from './conversations.js';
import type { TokenUsage } from './pricing.js';
import { SYSTEM_PROMPT } from './prompt.js';
import {
  estimateInput,
  ProviderError,
  type ChatMessage,
  type ChatProvider,
  type ChatRequest,
} from './providers/types.js';
import { assertBudget, recordUsage, refundPoints, reserveAppRequest, spendPoints } from './usage.js';

const HISTORY_MESSAGES = 10;
const HISTORY_CHARS = 12_000;
const TITLE_CHARS = 60;

const MODES = {
  fast: { points: 1, maxTokens: 1500, effort: 'low' },
  deep: { points: 3, maxTokens: 3000, effort: 'medium' },
} as const;

const REFUSED = 'Aku tidak bisa membantu untuk permintaan itu.';
const CUT_OFF = "(jawaban terpotong, ketik 'lanjutkan')";
const INTERRUPTED = '(jawaban terputus)';

export const chatSchema = z.object({
  message: z
    .string({ error: 'Pesan wajib diisi' })
    .trim()
    .min(1, 'Pesan wajib diisi')
    .max(2000, 'Pesan maksimal 2000 karakter'),
  conversationId: z.string().nullish(),
  taskId: z.string().nullish(),
  mode: z.enum(['fast', 'deep'], { error: 'Mode tidak dikenal' }).default('fast'),
});

export type ChatEvent =
  | { event: 'meta'; data: { conversationId: string; messageId: string } }
  | { event: 'delta'; data: { text: string } }
  | { event: 'done'; data: { usage: TokenUsage; remainingPoints: number; truncated: boolean } }
  | { event: 'error'; data: { code: string; message: string } };

/** Pesan terakhir bergantian user/assistant, diawali dan diakhiri pesan user, tanpa identitas. */
async function history(user: User, conversationId: string): Promise<ChatMessage[]> {
  const rows = await getDb()
    .select({ role: aiMessages.role, content: aiMessages.content })
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversationId))
    .orderBy(desc(aiMessages.createdAt))
    .limit(HISTORY_MESSAGES);
  const out: ChatMessage[] = [];
  let chars = 0;
  for (const row of rows) {
    const content = redactIdentity(user, row.content);
    chars += content.length;
    if (out.length && chars > HISTORY_CHARS) break;
    // Pertanyaan yang jawabannya terputus bisa membuat dua pesan user berurutan: gabungkan.
    if (out[0]?.role === row.role) out[0].content = `${content}\n\n${out[0].content}`;
    else out.unshift({ role: row.role, content });
  }
  if (out[0]?.role === 'assistant') out.shift();
  return out;
}

/** Error penyedia → kode dan pesan ramah. Detail hanya ke log (tanpa isi percakapan). */
function friendlyError(err: unknown, logger: Logger): { code: string; message: string } {
  const known = err instanceof ProviderError ? err : null;
  logger.error(
    {
      reason: known?.message ?? (err instanceof Error ? err.name : 'unknown'),
      status: known?.meta.status,
      requestId: known?.meta.requestId,
    },
    'panggilan AI gagal',
  );
  if (known?.kind === 'busy')
    return { code: 'AI_BUSY', message: 'Asisten sedang ramai, coba lagi sebentar.' };
  if (known?.kind === 'network')
    return { code: 'AI_UNREACHABLE', message: 'Asisten tidak bisa dihubungi. Coba lagi sebentar lagi.' };
  return { code: 'AI_ERROR', message: 'Asisten sedang bermasalah. Coba lagi nanti.' };
}

/** Penyedia beserta konfigurasinya yang dipakai untuk satu percobaan. */
interface Target {
  config: ModeConfig;
  provider: ChatProvider;
}

interface ChatInput {
  user: User;
  body: z.output<typeof chatSchema>;
}

export function createChat(env: Env, providers: Record<AiMode, ChatProvider | null>, defaultLogger: Logger) {
  let active = 0;
  const config = aiConfig(env);
  const target = (mode: AiMode): Target | null => {
    const [c, provider] = [config[mode], providers[mode]];
    return c && provider ? { config: c, provider } : null;
  };
  const paidDeep = target('deep');
  const backup = env.AI_FALLBACK_TO_DEEP && paidDeep && !paidDeep.config.free ? paidDeep : null;

  /** Cadangan berbayar untuk mode Cepat; null bila tidak diaktifkan atau anggaran bulan ini habis. */
  async function fallback(mode: AiMode, day: string, logger: Logger): Promise<Target | null> {
    if (mode !== 'fast' || !backup) return null;
    return assertBudget(env, day, logger).then(
      () => backup,
      () => null,
    );
  }

  /**
   * Semua pemeriksaan (validasi, kuota, anggaran) selesai sebelum `open()` dipanggil, sehingga
   * kegagalannya masih berupa respons JSON biasa. `open()` mengirim header SSE dan mengembalikan pengirim event.
   */
  return async function chat(
    { user, body }: ChatInput,
    open: () => { send: (e: ChatEvent) => void; signal: AbortSignal },
    logger: Logger = defaultLogger,
  ): Promise<void> {
    const primary = target(body.mode);
    if (!primary) throw new AppError(503, 'AI_DISABLED', 'Mode ini tidak tersedia. Pilih mode lain.');
    const found = body.conversationId ? await requireConversation(user.id, body.conversationId) : null;
    // Tugas yang diminta harus milik user; percakapan lama tetap membawa tugasnya.
    const taskId = body.taskId ? requireUuid(body.taskId, TASK_NOT_FOUND) : (found?.taskId ?? null);
    const task = taskId ? await getTask(user.id, taskId) : null;

    if (active >= env.AI_MAX_CONCURRENT)
      throw new AppError(503, 'AI_BUSY', 'Asisten sedang ramai, coba lagi sebentar.');
    active++;
    try {
      const day = localDateString(new Date());
      if (!primary.config.free) await assertBudget(env, day, logger);
      const { points } = MODES[body.mode];
      const remainingPoints = await spendPoints(user.id, day, points, env.AI_DAILY_POINTS);
      const { turn, first } = await start().catch(async (err: unknown) => {
        await refundPoints(user.id, day, points);
        throw err;
      });
      await answer({ user, body, turn, first, day, remainingPoints, logger }, open());

      async function start() {
        const first = (await reserveAppRequest(primary!.config, day))
          ? primary!
          : await fallback(body.mode, day, logger);
        if (!first)
          throw new AppError(
            429,
            'AI_FREE_QUOTA',
            'Kuota AI gratis hari ini habis untuk semua pengguna, coba lagi besok.',
          );
        return { first, turn: await prepare(user, body.message, found, task) };
      }
    } finally {
      active--;
    }
  };

  /** Simpan pesan user (dan percakapan baru) lalu susun prompt. */
  async function prepare(user: User, message: string, found: Conversation | null, task: Task | null) {
    const saved = await getDb().transaction(async (tx) => {
      const [conversation] = found
        ? await tx
            .update(aiConversations)
            .set({ updatedAt: new Date(), ...(task ? { taskId: task.id } : {}) })
            .where(eq(aiConversations.id, found.id))
            .returning()
        : await tx
            .insert(aiConversations)
            .values({ userId: user.id, title: message.slice(0, TITLE_CHARS), taskId: task?.id ?? null })
            .returning();
      if (!conversation) throw new Error('gagal menyimpan percakapan');
      const [question] = await tx
        .insert(aiMessages)
        .values({ conversationId: conversation.id, role: 'user', content: message })
        .returning({ id: aiMessages.id });
      if (!question) throw new Error('gagal menyimpan pesan');
      return { conversationId: conversation.id, questionId: question.id };
    });
    const [context, messages] = await Promise.all([
      buildContext(user, task),
      history(user, saved.conversationId),
    ]);
    return { ...saved, isNew: !found, context, messages };
  }

  async function answer(
    {
      user,
      body,
      turn,
      first,
      day,
      remainingPoints,
      logger,
    }: ChatInput & {
      turn: Awaited<ReturnType<typeof prepare>>;
      first: Target;
      day: string;
      remainingPoints: number;
      logger: Logger;
    },
    { send, signal }: { send: (e: ChatEvent) => void; signal: AbortSignal },
  ): Promise<void> {
    const mode = MODES[body.mode];
    let used = first;
    const messageId = randomUUID();
    let text = '';
    const emit = (delta: string) => {
      text += delta;
      send({ event: 'delta', data: { text: delta } });
    };
    const append = (note: string) => emit(text ? `\n\n${note}` : note);
    const save = (usage: TokenUsage) =>
      getDb()
        .insert(aiMessages)
        .values({
          id: messageId,
          conversationId: turn.conversationId,
          role: 'assistant',
          content: text,
          model: used.config.model.slice(0, 40),
          inputTokens: usage.input,
          outputTokens: usage.output,
        });

    send({ event: 'meta', data: { conversationId: turn.conversationId, messageId } });
    const request: ChatRequest = {
      system: SYSTEM_PROMPT,
      context: turn.context,
      messages: turn.messages,
      maxTokens: mode.maxTokens,
      effort: mode.effort,
      signal,
    };
    const run = () => used.provider.stream(request, emit);
    try {
      const result = await run().catch(async (err: unknown) => {
        if (!(err instanceof ProviderError) || err.kind !== 'busy') throw err;
        const retry = !text && !signal.aborted && used !== backup;
        const next = retry ? await fallback(body.mode, day, logger) : null;
        if (!next) throw err;
        logger.warn({ status: err.meta.status }, 'penyedia AI Cepat gagal, dialihkan ke Teliti');
        used = next;
        return run();
      });
      const truncated = result.stopReason === 'max_tokens';
      const usage: TokenUsage = { input: result.inputTokens, output: result.outputTokens };
      if (!text && result.stopReason === 'end') {
        await recordUsage(user.id, day, used.config, usage);
        throw new ProviderError('other', 'jawaban kosong');
      }
      if (result.stopReason === 'refusal') append(REFUSED);
      else if (truncated) append(CUT_OFF);
      await recordUsage(user.id, day, used.config, usage);
      await save(usage);
      send({ event: 'done', data: { usage, remainingPoints, truncated } });
    } catch (err) {
      const gone = signal.aborted;
      const problem = gone ? null : friendlyError(err, logger);
      if (gone || text) {
        // Terhenti di tengah: input dari penyedia bila sempat dilaporkan, output ditaksir dari teksnya.
        const seen = err instanceof ProviderError ? err.meta.inputTokens : undefined;
        const usage = { input: seen ?? estimateInput(request), output: Math.ceil(text.length / 3) };
        await recordUsage(user.id, day, used.config, usage);
        if (text) {
          append(INTERRUPTED);
          await save(usage);
        }
      } else {
        // Gagal total: poin kembali dan pertanyaannya dibuang agar bisa dikirim ulang.
        await refundPoints(user.id, day, mode.points);
        await (turn.isNew
          ? getDb().delete(aiConversations).where(eq(aiConversations.id, turn.conversationId))
          : getDb().delete(aiMessages).where(eq(aiMessages.id, turn.questionId)));
      }
      if (problem) send({ event: 'error', data: problem });
    }
  }
}
