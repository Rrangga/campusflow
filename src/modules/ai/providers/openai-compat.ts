/** Penyedia berformat OpenAI (`/chat/completions`): Groq, Cerebras, OpenRouter, dan sejenisnya. */
import {
  estimateInput,
  estimateTokens,
  ProviderError,
  statusKind,
  type ChatProvider,
  type ChatResult,
} from './types.js';

const IDLE_MS = 60_000;

interface Chunk {
  choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
  error?: { code?: unknown } | null;
}

const STOP: Partial<Record<string, ChatResult['stopReason']>> = {
  stop: 'end',
  length: 'max_tokens',
  content_filter: 'refusal',
};

/** Isi tiap baris `data:`; tahan terhadap potongan di tengah baris maupun di tengah karakter UTF-8. */
async function* dataLines(body: ReadableStream<Uint8Array>, onChunk: () => void): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    onChunk();
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
  }
  if (buffer.startsWith('data:')) yield buffer.slice(5).trim();
}

function parseChunk(data: string): Chunk {
  try {
    return JSON.parse(data) as Chunk;
  } catch {
    throw new ProviderError('other', 'potongan stream bukan JSON');
  }
}

export function openAiCompatProvider(cfg: {
  baseUrl: string;
  apiKey: string;
  model: string;
  idleMs?: number;
}): ChatProvider {
  const idleMs = cfg.idleMs ?? IDLE_MS;
  return {
    async stream(req, onText) {
      const idle = new AbortController();
      const timer = setTimeout(() => idle.abort(), idleMs);
      let text = '';
      let usage: Chunk['usage'];
      let finish: string | undefined;
      try {
        const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify({
            model: cfg.model,
            stream: true,
            stream_options: { include_usage: true },
            max_tokens: req.maxTokens,
            messages: [{ role: 'system', content: `${req.system}\n\n${req.context}` }, ...req.messages],
          }),
          redirect: 'error', // kunci API tidak boleh ikut ke alamat lain
          signal: AbortSignal.any([req.signal, idle.signal]),
        });
        if (!res.ok || !res.body) {
          await res.body?.cancel();
          throw new ProviderError(statusKind(res.status), `HTTP ${res.status}`, {
            status: res.status,
            requestId: res.headers.get('x-request-id'),
          });
        }
        for await (const data of dataLines(res.body, () => timer.refresh())) {
          if (data === '[DONE]') break;
          if (!data) continue;
          const chunk = parseChunk(data);
          if (chunk.error) {
            const status = Number(chunk.error.code);
            throw new ProviderError(status ? statusKind(status) : 'other', 'galat di tengah stream', {
              ...(status ? { status } : {}),
            });
          }
          const choice = chunk.choices?.[0];
          if (choice?.delta?.content) {
            text += choice.delta.content;
            onText(choice.delta.content);
          }
          finish = choice?.finish_reason ?? finish;
          usage = chunk.usage ?? usage;
        }
        if (!finish) throw new ProviderError('network', 'stream berhenti sebelum selesai');
        return {
          inputTokens: usage?.prompt_tokens ?? estimateInput(req),
          outputTokens: usage?.completion_tokens ?? estimateTokens(text),
          stopReason: STOP[finish] ?? 'other',
        };
      } catch (err) {
        if (err instanceof ProviderError) throw err;
        if (req.signal.aborted) throw new ProviderError('aborted', 'dibatalkan');
        throw new ProviderError('network', idle.signal.aborted ? 'tidak ada respons' : 'koneksi gagal');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
