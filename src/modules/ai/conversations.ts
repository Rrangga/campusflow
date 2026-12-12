import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '../../db/client.js';
import { aiConversations, aiMessages } from '../../db/schema.js';
import { notFound } from '../../lib/errors.js';
import { requireUuid } from '../../lib/ids.js';

const CONVERSATION_NOT_FOUND = 'Percakapan tidak ditemukan.';
const MESSAGE_NOT_FOUND = 'Pesan tidak ditemukan.';
const LIST_LIMIT = 30;

export type Conversation = typeof aiConversations.$inferSelect;

export const feedbackSchema = z.object({
  value: z.union([z.literal(1), z.literal(-1)], { error: 'Nilai harus 1 atau -1' }),
});

export async function requireConversation(userId: string, rawId: unknown): Promise<Conversation> {
  const id = requireUuid(rawId, CONVERSATION_NOT_FOUND);
  const [row] = await getDb()
    .select()
    .from(aiConversations)
    .where(and(eq(aiConversations.id, id), eq(aiConversations.userId, userId)))
    .limit(1);
  if (!row) throw notFound(CONVERSATION_NOT_FOUND);
  return row;
}

export async function listConversations(userId: string) {
  return getDb()
    .select({
      id: aiConversations.id,
      title: aiConversations.title,
      updatedAt: aiConversations.updatedAt,
    })
    .from(aiConversations)
    .where(eq(aiConversations.userId, userId))
    .orderBy(desc(aiConversations.updatedAt))
    .limit(LIST_LIMIT);
}

export async function conversationDetail(userId: string, rawId: unknown) {
  const c = await requireConversation(userId, rawId);
  const messages = await getDb()
    .select({
      id: aiMessages.id,
      role: aiMessages.role,
      content: aiMessages.content,
      feedback: aiMessages.feedback,
      createdAt: aiMessages.createdAt,
    })
    .from(aiMessages)
    .where(eq(aiMessages.conversationId, c.id))
    .orderBy(asc(aiMessages.createdAt));
  return { id: c.id, title: c.title, taskId: c.taskId, updatedAt: c.updatedAt, messages };
}

export async function deleteConversation(userId: string, rawId: unknown): Promise<void> {
  const c = await requireConversation(userId, rawId);
  await getDb().delete(aiConversations).where(eq(aiConversations.id, c.id));
}

export async function setFeedback(userId: string, rawId: unknown, value: 1 | -1) {
  const id = requireUuid(rawId, MESSAGE_NOT_FOUND);
  const [row] = await getDb()
    .select({ id: aiMessages.id })
    .from(aiMessages)
    .innerJoin(aiConversations, eq(aiConversations.id, aiMessages.conversationId))
    .where(and(eq(aiMessages.id, id), eq(aiMessages.role, 'assistant'), eq(aiConversations.userId, userId)))
    .limit(1);
  if (!row) throw notFound(MESSAGE_NOT_FOUND);
  await getDb().update(aiMessages).set({ feedback: value }).where(eq(aiMessages.id, id));
  return { id, feedback: value };
}
