import Anthropic from '@anthropic-ai/sdk';
import { isLocalDev, type Env } from '../../config/env.js';

/** Bagian MessageStream SDK yang dipakai; test dan stub dev cukup menyediakan ini. */
export interface AiStream {
  on(event: 'text', listener: (delta: string) => void): unknown;
  finalMessage(): Promise<Anthropic.Message>;
  abort(): void;
  readonly currentMessage: Anthropic.Message | undefined;
}

export interface AiClient {
  messages: { stream(params: Anthropic.MessageStreamParams): AiStream };
}

/** null = fitur AI nonaktif. Tanpa kunci di dev lokal dipakai stub agar layar chat bisa dicoba. */
export function createAiClient(env: Env): AiClient | null {
  if (env.ANTHROPIC_API_KEY)
    return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 60_000 });
  return isLocalDev(env) ? stubClient : null;
}

const STUB_ANSWER = `Ini jawaban contoh dari stub pengembangan, bukan dari model AI.

1. **Pahami dulu** apa yang diminta soal.
2. Pecah menjadi langkah kecil, misalnya \`SELECT\` lalu \`JOIN\`.

\`\`\`sql
SELECT m.nama, COUNT(*) AS jumlah_pinjam
FROM mahasiswa m JOIN peminjaman p ON p.mahasiswa_id = m.id
GROUP BY m.nama;
\`\`\`

Langkah berikutnya: coba tulis versimu sendiri, lalu tempel di sini untuk dicek.`;

const stubClient: AiClient = {
  messages: {
    stream({ model, messages }) {
      let aborted = false;
      const listeners: Array<(delta: string) => void> = [];
      const message = (output: number): Anthropic.Message =>
        ({
          id: 'msg_stub',
          type: 'message',
          role: 'assistant',
          model,
          content: [{ type: 'text', text: STUB_ANSWER }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: JSON.stringify(messages).length >> 2, output_tokens: output },
        }) as Anthropic.Message;
      const run = (async () => {
        for (const piece of STUB_ANSWER.match(/[\s\S]{1,12}/g) ?? []) {
          await new Promise((r) => setTimeout(r, 25));
          if (aborted) throw new Anthropic.APIUserAbortError();
          listeners.forEach((l) => l(piece));
        }
        return message(STUB_ANSWER.length >> 2);
      })();
      run.catch(() => {}); // ditangani pemanggil finalMessage()
      return {
        on: (_event, listener) => listeners.push(listener),
        finalMessage: () => run,
        abort: () => {
          aborted = true;
        },
        currentMessage: message(0),
      };
    },
  },
};
