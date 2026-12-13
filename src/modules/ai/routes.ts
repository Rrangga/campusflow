import { Router, type Response } from 'express';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { parseOrThrow } from '../../lib/validate.js';
import { currentUser, requireAuth } from '../../middleware/auth.js';
import type { RateLimiters } from '../../middleware/rate-limit.js';
import { aiModes, incompleteModes } from './config.js';
import {
  conversationDetail,
  deleteConversation,
  feedbackSchema,
  listConversations,
  setFeedback,
} from './conversations.js';
import { createProviders, type AiClient } from './providers/index.js';
import { chatSchema, createChat, type ChatEvent } from './service.js';
import { quota } from './usage.js';

/** Cloudflare memutus koneksi yang diam, jadi kirim komentar SSE berkala. */
const HEARTBEAT_MS = 15_000;

function openSse(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const closed = new AbortController();
  const heartbeat = setInterval(() => res.write(':\n\n'), HEARTBEAT_MS);
  // 'close' pada req sudah terpicu begitu body selesai dibaca; putusnya klien terlihat di res.
  res.on('close', () => {
    clearInterval(heartbeat);
    if (!res.writableFinished) closed.abort();
  });
  const send = ({ event, data }: ChatEvent) => {
    if (!closed.signal.aborted) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  return { send, signal: closed.signal };
}

export function aiRouter(env: Env, limits: RateLimiters, logger: Logger, override?: AiClient): Router {
  const router = Router();
  const chat = createChat(env, createProviders(env, override), logger);
  const modes = aiModes(env);
  const incomplete = incompleteModes(env);
  if (incomplete.length)
    logger.warn(
      { modes: incomplete },
      'penyedia AI belum lengkap (model, base URL, kunci): mode disembunyikan',
    );

  router.use('/ai', requireAuth);

  router.post('/ai/chat', limits.aiChat, async (req, res) => {
    if (!modes.fast && !modes.deep)
      throw new AppError(503, 'AI_DISABLED', 'Asisten AI belum aktif di server ini.');
    const body = parseOrThrow(chatSchema, req.body);
    try {
      await chat({ user: currentUser(req), body }, () => openSse(res));
    } catch (err) {
      if (!res.headersSent) throw err;
      logger.error({ err }, 'stream AI terhenti');
    }
    res.end();
  });

  router.get('/ai/quota', async (req, res) => {
    res.json({
      enabled: modes.fast || modes.deep,
      ...(await quota(currentUser(req).id, env.AI_DAILY_POINTS)),
    });
  });

  router.get('/ai/conversations', async (req, res) => {
    res.json({ conversations: await listConversations(currentUser(req).id) });
  });

  router.get('/ai/conversations/:id', async (req, res) => {
    res.json({ conversation: await conversationDetail(currentUser(req).id, req.params.id) });
  });

  router.delete('/ai/conversations/:id', async (req, res) => {
    await deleteConversation(currentUser(req).id, req.params.id);
    res.status(204).end();
  });

  router.post('/ai/messages/:id/feedback', async (req, res) => {
    const { value } = parseOrThrow(feedbackSchema, req.body);
    res.json({ message: await setFeedback(currentUser(req).id, req.params.id, value) });
  });

  return router;
}
