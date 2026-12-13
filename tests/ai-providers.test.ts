import type Anthropic from '@anthropic-ai/sdk';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getPool } from '../src/db/client.js';
import { openAiCompatProvider } from '../src/modules/ai/providers/openai-compat.js';
import type { AiClient } from '../src/modules/ai/providers/index.js';
import type { ChatRequest } from '../src/modules/ai/providers/types.js';
import { createTestApp, createUser, relaxedLimits, resetDb, type LoggedInUser } from './helpers.js';

const BASE_URL = 'https://api.groq.com/openai/v1';
const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  await resetDb();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

/** Respons SSE dari potongan byte apa adanya. */
const sse = (chunks: Array<string | Uint8Array>, { hang = false, fail = false } = {}) =>
  new Response(
    new ReadableStream<Uint8Array>({
      async start(c) {
        for (const x of chunks) c.enqueue(typeof x === 'string' ? new TextEncoder().encode(x) : x);
        if (fail) {
          await new Promise((r) => setTimeout(r, 5));
          c.error(new Error('putus'));
        } else if (!hang) c.close();
      },
    }),
    { status: 200 },
  );
const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
const finish = (reason = 'stop') =>
  `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })}\n\n`;
const usage = `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 9 } })}\n\n`;
const DONE = 'data: [DONE]\n\n';
const answer = () => sse([delta('Halo, '), delta('ini gratis.'), finish(), usage, DONE]);

describe('openai-compat', () => {
  const run = async (signal = new AbortController().signal, idleMs = 60_000) => {
    const seen: string[] = [];
    const req: ChatRequest = {
      system: 'ATURAN',
      context: 'KONTEKS',
      messages: [{ role: 'user', content: 'Hai' }],
      maxTokens: 50,
      effort: 'low',
      signal,
    };
    const provider = openAiCompatProvider({ baseUrl: BASE_URL, apiKey: 'rahasia', model: 'm', idleMs });
    const result = await provider
      .stream(req, (t) => seen.push(t))
      .then(
        (ok) => ({ ok, err: null }),
        (err) => ({ ok: null, err }),
      );
    return { ...result, text: seen.join('') };
  };

  it('terpotong di tengah baris dan di tengah karakter UTF-8 tetap terbaca utuh', async () => {
    const bytes = new TextEncoder().encode(
      `: ping\r\n\r\n${delta('Rumus é → ')}${delta('∑x²')}${finish()}${usage}${DONE}`,
    );
    fetchMock.mockResolvedValue(sse(Array.from(bytes, (b) => Uint8Array.of(b))));
    const r = await run();
    expect(r.text).toBe('Rumus é → ∑x²');
    expect(r.ok).toEqual({ inputTokens: 120, outputTokens: 9, stopReason: 'end' });
  });

  it('mengirim badan permintaan baku tanpa parameter khusus', async () => {
    fetchMock.mockResolvedValue(answer());
    await run();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE_URL}/chat/completions`);
    expect(init).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer rahasia' } });
    expect(JSON.parse(String(init?.body))).toEqual({
      model: 'm',
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: 50,
      messages: [
        { role: 'system', content: 'ATURAN\n\nKONTEKS' },
        { role: 'user', content: 'Hai' },
      ],
    });
  });

  it.each([
    ['length', 'max_tokens'],
    ['content_filter', 'refusal'],
  ])('finish_reason %s → %s; tanpa usage token ditaksir', async (reason, stopReason) => {
    fetchMock.mockResolvedValue(sse([delta('12345678'), finish(reason), DONE]));
    expect((await run()).ok).toEqual({ inputTokens: 4, outputTokens: 2, stopReason });
  });

  it.each([
    [429, 'busy'],
    [503, 'busy'],
    [401, 'other'],
  ])('HTTP %i → %s, tanpa membocorkan isi respons', async (status, kind) => {
    fetchMock.mockResolvedValue(new Response('detail rahasia', { status }));
    const { err } = await run();
    expect(err).toMatchObject({ kind, meta: { status } });
    expect(String(err)).not.toContain('rahasia');
  });

  it('koneksi gagal, putus di tengah, atau berhenti tanpa selesai → network', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect((await run()).err.kind).toBe('network');
    fetchMock.mockResolvedValueOnce(sse([delta('se')], { fail: true }));
    expect(await run()).toMatchObject({ text: 'se', err: { kind: 'network' } });
    fetchMock.mockResolvedValueOnce(sse([delta('se')]));
    expect((await run()).err.kind).toBe('network');
  });

  it('galat di tengah stream dikenali', async () => {
    fetchMock.mockResolvedValue(sse([delta('a'), 'data: {"error":{"code":502,"message":"x"}}\n\n']));
    expect((await run()).err).toMatchObject({ kind: 'busy', meta: { status: 502 } });
  });

  it('diam terlalu lama → network; dibatalkan klien → aborted', async () => {
    // fetch asli memutus body saat signal di-abort; tiruannya melakukan hal yang sama.
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_, reject) =>
          init!.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))),
        ),
    );
    expect((await run(undefined, 20)).err.kind).toBe('network');
    const c = new AbortController();
    setTimeout(() => c.abort(), 20);
    expect((await run(c.signal)).err.kind).toBe('aborted');
  });
});

const FREE = {
  AI_FAST_PROVIDER: 'openai_compat',
  AI_FAST_MODEL: 'model-gratis',
  AI_FAST_BASE_URL: BASE_URL,
  AI_FAST_API_KEY: 'kunci-gratis',
  AI_FAST_FREE: 'true',
};

function paidClient() {
  const calls: Anthropic.MessageStreamParams[] = [];
  const client: AiClient = {
    messages: {
      stream(params) {
        calls.push(params);
        let listener: (t: string) => void = () => {};
        return {
          on: (_e, l) => (listener = l),
          abort() {},
          currentMessage: undefined,
          async finalMessage() {
            listener('Dari Teliti.');
            return {
              stop_reason: 'end_turn',
              usage: { input_tokens: 10, output_tokens: 5 },
            } as unknown as Anthropic.Message;
          },
        };
      },
    },
  };
  return { client, calls };
}

const ask = (u: LoggedInUser, body: object = {}) =>
  u.agent.post('/api/ai/chat').send({ message: 'Apa itu normalisasi?', ...body });
const rows = async (sql: string) => (await getPool().query(sql)).rows;
const appWith = (env: object, paid = paidClient()) => ({
  app: createTestApp({ ...FREE, ...env }, relaxedLimits, { aiClient: paid.client }),
  paid,
});

describe('penyedia gratis di chat', () => {
  it('biaya 0, token dan penghitung aplikasi tercatat, identitas tidak terkirim', async () => {
    fetchMock.mockImplementation(async () => answer());
    const u = await createUser(appWith({}).app, { name: 'Siti Nurhaliza' });
    await u.agent.post('/api/tasks').send({
      title: `Laporan ${u.user.name}`,
      course: 'Fisika',
      dueAt: new Date(Date.now() + 864e5).toISOString(),
    });
    const res = await ask(u, { message: `Aku ${u.user.name}, ${u.user.nim}, ${u.user.email}. Bantu.` });
    expect(res.text).toContain('ini gratis.');
    expect(res.text).toContain('"remainingPoints":29');
    expect(await rows('select input_tokens i, output_tokens o, cost_micro_usd::int c from ai_usage')).toEqual(
      [{ i: 120, o: 9, c: 0 }],
    );
    expect(await rows('select provider_key k, requests r from ai_app_usage')).toEqual([
      { k: `${BASE_URL}|model-gratis`, r: 1 },
    ]);
    const sent = String(fetchMock.mock.calls[0]?.[1]?.body);
    for (const secret of [u.user.name, u.user.nim, u.user.email]) expect(sent).not.toContain(secret);
    expect(sent).toContain('Laporan [nama]');
  });

  it('jatah aplikasi habis → 429 AI_FREE_QUOTA untuk semua user, poin tidak terpakai', async () => {
    fetchMock.mockImplementation(async () => answer());
    const { app } = appWith({ AI_FAST_APP_DAILY_REQUESTS: '1' });
    const [a, b] = [await createUser(app), await createUser(app)];
    await ask(a).expect(200);
    const res = await ask(b);
    expect([res.status, res.body.error.code]).toEqual([429, 'AI_FREE_QUOTA']);
    expect((await b.agent.get('/api/ai/quota')).body.usedPoints).toBe(0);
    expect((await b.agent.get('/api/ai/conversations')).body.conversations).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('anggaran berbayar yang habis tidak menghentikan mode gratis', async () => {
    fetchMock.mockImplementation(async () => answer());
    const u = await createUser(appWith({ AI_MONTHLY_BUDGET_USD: '0', ANTHROPIC_API_KEY: 'k' }).app);
    await ask(u).expect(200);
    expect((await ask(u, { mode: 'deep' })).body.error.code).toBe('AI_BUDGET');
  });

  it('mode yang tidak terkonfigurasi: meta false dan 503, tanpa memakai poin', async () => {
    const { app } = appWith({});
    expect((await request(app).get('/api/meta')).body.ai).toEqual({ fast: true, deep: false });
    const u = await createUser(app);
    const res = await ask(u, { mode: 'deep' });
    expect([res.status, res.body.error.code]).toEqual([503, 'AI_DISABLED']);
    expect((await u.agent.get('/api/ai/quota')).body).toMatchObject({ enabled: true, usedPoints: 0 });
  });

  it('jawaban kosong dianggap gagal dan poin kembali', async () => {
    fetchMock.mockResolvedValue(sse([finish(), usage, DONE]));
    const u = await createUser(appWith({}).app);
    expect((await ask(u)).text).toContain('AI_ERROR');
    expect((await u.agent.get('/api/ai/quota')).body.usedPoints).toBe(0);
  });
});

describe('AI_FALLBACK_TO_DEEP', () => {
  const ON = { AI_FALLBACK_TO_DEEP: 'true', ANTHROPIC_API_KEY: 'k' };
  const busy = async () => new Response('', { status: 429 });

  it('Cepat 429 → sekali ke Teliti, poin Cepat, biaya Teliti', async () => {
    fetchMock.mockImplementation(busy);
    const { app, paid } = appWith(ON);
    const u = await createUser(app);
    const res = await ask(u);
    expect(res.text).toContain('Dari Teliti.');
    expect(res.text).toContain('"remainingPoints":29');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(paid.calls).toHaveLength(1);
    expect(paid.calls[0]).toMatchObject({ model: 'claude-sonnet-5-5', max_tokens: 1500 });
    expect(await rows('select cost_micro_usd::int c from ai_usage')).toEqual([{ c: 70 }]);
    expect(await rows("select model from ai_messages where role = 'assistant'")).toEqual([
      { model: 'claude-sonnet-5-5' },
    ]);
  });

  it('jatah gratis habis → langsung ke Teliti', async () => {
    fetchMock.mockImplementation(async () => answer());
    const { app, paid } = appWith({ ...ON, AI_FAST_APP_DAILY_REQUESTS: '1' });
    const u = await createUser(app);
    await ask(u).expect(200);
    expect((await ask(u)).text).toContain('Dari Teliti.');
    expect(paid.calls).toHaveLength(1);
  });

  it.each([
    ['dimatikan', { ANTHROPIC_API_KEY: 'k' }],
    ['Teliti tidak terkonfigurasi', { AI_FALLBACK_TO_DEEP: 'true' }],
    ['anggaran habis', { ...ON, AI_MONTHLY_BUDGET_USD: '0' }],
  ])('%s → AI_BUSY, poin kembali', async (_n, env) => {
    fetchMock.mockImplementation(busy);
    const { app, paid } = appWith(env);
    const u = await createUser(app);
    expect((await ask(u)).text).toContain('AI_BUSY');
    expect(paid.calls).toHaveLength(0);
    expect((await u.agent.get('/api/ai/quota')).body.usedPoints).toBe(0);
  });
});

it('/privasi menyebut penyedia yang benar-benar aktif', async () => {
  const text = async (env: object) => (await request(createTestApp(env)).get('/privasi')).text;
  expect(await text({})).toContain('Chat AI sedang tidak aktif');
  expect(await text({})).not.toContain('Anthropic');
  const mixed = await text({ ...FREE, ANTHROPIC_API_KEY: 'k', AI_FALLBACK_TO_DEEP: 'true' });
  expect(mixed).toContain('Groq (api.groq.com) dengan model model-gratis, memakai layanan gratis');
  expect(mixed).toContain('Anthropic dengan model claude-sonnet-5-5');
  expect(mixed).toContain('dialihkan ke penyedia mode Teliti');
  expect(mixed).not.toContain('kunci-gratis');
});
