import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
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
import type { AiClient, AiStream } from './client.js';
import { buildContext, redactIdentity } from './context.js';
import { requireConversation, type Conversation } from './conversations.js';
import { tokensOf, type TokenUsage } from './pricing.js';
import { SYSTEM_PROMPT } from './prompt.js';
import { assertBudget, recordUsage, refundPoints, spendPoints } from './usage.js';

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
async function history(user: User, conversationId: string): Promise<Anthropic.MessageParam[]> {
  const rows = await getDb()
    .select({ role: aiMessages.role, content: aiMessages.content })
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, conversationId))
    .orderBy(desc(aiMessages.createdAt))
    .limit(HISTORY_MESSAGES);
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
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

/** Error SDK → kode dan pesan ramah. Detail hanya ke log (tanpa isi percakapan). */
function friendlyError(err: unknown, logger: Logger): { code: string; message: string } {
  const api = err instanceof Anthropic.APIError ? err : null;
  logger.error(
    { errName: err instanceof Error ? err.name : 'unknown', status: api?.status, requestId: api?.requestID },
    'panggilan AI gagal',
  );
  if (err instanceof Anthropic.RateLimitError || (api?.status ?? 0) >= 500)
    return { code: 'AI_BUSY', message: 'Asisten sedang ramai, coba lagi sebentar.' };
  if (err instanceof Anthropic.APIConnectionError)
    return { code: 'AI_UNREACHABLE', message: 'Asisten tidak bisa dihubungi. Coba lagi sebentar lagi.' };
  return { code: 'AI_ERROR', message: 'Asisten sedang bermasalah. Coba lagi nanti.' };
}

/** Pemakaian saat stream terhenti: input dari pesan awal, output ditaksir dari teks yang sudah keluar. */
function partialUsage(stream: AiStream, text: string): TokenUsage {
  const seen = stream.currentMessage ? tokensOf(stream.currentMessage.usage) : { input: 0, output: 0 };
  return { input: seen.input, output: Math.max(seen.output, Math.ceil(text.length / 3)) };
}

interface ChatInput {
  user: User;
  body: z.output<typeof chatSchema>;
}

export function createChat(env: Env, client: AiClient, defaultLogger: Logger) {
  let active = 0;

  /**
   * Semua pemeriksaan (validasi, kuota, anggaran) selesai sebelum `open()` dipanggil, sehingga
   * kegagalannya masih berupa respons JSON biasa. `open()` mengirim header SSE dan mengembalikan pengirim event.
   */
  return async function chat(
    { user, body }: ChatInput,
    open: () => { send: (e: ChatEvent) => void; signal: AbortSignal },
    logger: Logger = defaultLogger,
  ): Promise<void> {
    const found = body.conversationId ? await requireConversation(user.id, body.conversationId) : null;
    // Tugas yang diminta harus milik user; percakapan lama tetap membawa tugasnya.
    const taskId = body.taskId ? requireUuid(body.taskId, TASK_NOT_FOUND) : (found?.taskId ?? null);
    const task = taskId ? await getTask(user.id, taskId) : null;

    if (active >= env.AI_MAX_CONCURRENT)
      throw new AppError(503, 'AI_BUSY', 'Asisten sedang ramai, coba lagi sebentar.');
    active++;
    try {
      const day = localDateString(new Date());
      await assertBudget(env, day, logger);
      const { points } = MODES[body.mode];
      const remainingPoints = await spendPoints(user.id, day, points, env.AI_DAILY_POINTS);
      const turn = await prepare(user, body.message, found, task).catch(async (err: unknown) => {
        await refundPoints(user.id, day, points);
        throw err;
      });
      await answer({ user, body, turn, day, remainingPoints, logger }, open());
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
      day,
      remainingPoints,
      logger,
    }: ChatInput & {
      turn: Awaited<ReturnType<typeof prepare>>;
      day: string;
      remainingPoints: number;
      logger: Logger;
    },
    { send, signal }: { send: (e: ChatEvent) => void; signal: AbortSignal },
  ): Promise<void> {
    const mode = MODES[body.mode];
    const model = body.mode === 'deep' ? env.AI_MODEL_DEEP : env.AI_MODEL_FAST;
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
          model: model.slice(0, 40),
          inputTokens: usage.input,
          outputTokens: usage.output,
        });

    send({ event: 'meta', data: { conversationId: turn.conversationId, messageId } });
    let stream: AiStream | undefined;
    const abort = () => stream?.abort();
    try {
      stream = client.messages.stream({
        model,
        max_tokens: mode.maxTokens,
        output_config: { effort: mode.effort },
        system: [
          { type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: turn.context },
        ],
        messages: turn.messages,
      });
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      stream.on('text', emit);
      const final = await stream.finalMessage();
      const truncated = final.stop_reason === 'max_tokens';
      if (final.stop_reason === 'refusal') append(REFUSED);
      else if (truncated) append(CUT_OFF);
      const usage = tokensOf(final.usage);
      await recordUsage(user.id, day, model, usage);
      await save(usage);
      send({ event: 'done', data: { usage, remainingPoints, truncated } });
    } catch (err) {
      const gone = signal.aborted;
      const problem = gone ? null : friendlyError(err, logger);
      if (stream && (gone || text)) {
        const usage = partialUsage(stream, text);
        await recordUsage(user.id, day, model, usage);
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
    } finally {
      signal.removeEventListener('abort', abort);
    }
  }
}
