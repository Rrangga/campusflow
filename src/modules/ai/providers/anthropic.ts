import Anthropic from '@anthropic-ai/sdk';
import { ProviderError, statusKind, type ChatProvider, type ChatResult } from './types.js';

/** Bagian MessageStream SDK yang dipakai; test cukup menyediakan ini. */
export interface AiStream {
  on(event: 'text', listener: (delta: string) => void): unknown;
  finalMessage(): Promise<Anthropic.Message>;
  abort(): void;
  readonly currentMessage: Anthropic.Message | undefined;
}

export interface AiClient {
  messages: { stream(params: Anthropic.MessageStreamParams): AiStream };
}

export const anthropicClient = (apiKey: string): AiClient =>
  new Anthropic({ apiKey, maxRetries: 2, timeout: 60_000 });

/** Token input termasuk yang ditulis/dibaca dari cache. */
const inputOf = (u: Anthropic.Usage): number =>
  u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);

const STOP: Partial<Record<string, ChatResult['stopReason']>> = {
  end_turn: 'end',
  max_tokens: 'max_tokens',
  refusal: 'refusal',
};

function toProviderError(err: unknown, inputTokens?: number): ProviderError {
  const meta = inputTokens === undefined ? {} : { inputTokens };
  if (err instanceof Anthropic.APIUserAbortError) return new ProviderError('aborted', err.name, meta);
  if (err instanceof Anthropic.APIConnectionError) return new ProviderError('network', err.name, meta);
  if (err instanceof Anthropic.APIError)
    return new ProviderError(err.status ? statusKind(err.status) : 'other', err.name, {
      ...meta,
      status: err.status,
      requestId: err.requestID,
    });
  return new ProviderError('other', err instanceof Error ? err.name : 'unknown', meta);
}

export function anthropicProvider(client: AiClient, model: string): ChatProvider {
  return {
    async stream({ system, context, messages, maxTokens, effort, signal }, onText) {
      const stream = client.messages.stream({
        model,
        max_tokens: maxTokens,
        output_config: { effort },
        system: [
          { type: 'text', text: system, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: context },
        ],
        messages,
      });
      const abort = () => stream.abort();
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      stream.on('text', onText);
      try {
        const final = await stream.finalMessage();
        return {
          inputTokens: inputOf(final.usage),
          outputTokens: final.usage.output_tokens,
          stopReason: STOP[final.stop_reason ?? ''] ?? 'other',
        };
      } catch (err) {
        const seen = stream.currentMessage;
        throw toProviderError(err, seen && inputOf(seen.usage));
      } finally {
        signal.removeEventListener('abort', abort);
      }
    },
  };
}
