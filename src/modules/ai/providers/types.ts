/** Kontrak penyedia model. Semua kegagalan dilempar sebagai `ProviderError`. */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  /** Aturan tetap (sama untuk semua user). */
  system: string;
  /** Konteks mahasiswa; berbeda di setiap permintaan. */
  context: string;
  messages: ChatMessage[];
  maxTokens: number;
  effort: 'low' | 'medium';
  signal: AbortSignal;
}

export interface ChatResult {
  inputTokens: number;
  outputTokens: number;
  stopReason: 'end' | 'max_tokens' | 'refusal' | 'other';
}

export interface ChatProvider {
  stream(req: ChatRequest, onText: (text: string) => void): Promise<ChatResult>;
}

/** `busy` = 429/5xx: layak dicoba lagi atau dialihkan ke penyedia lain. */
export type ProviderErrorKind = 'busy' | 'network' | 'aborted' | 'other';

export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderErrorKind,
    /** Aman untuk log: tanpa isi percakapan dan tanpa kunci. */
    message: string,
    public readonly meta: { status?: number; requestId?: string | null; inputTokens?: number } = {},
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/** Taksiran kasar bila penyedia tidak melaporkan pemakaian. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

export const estimateInput = (req: Pick<ChatRequest, 'system' | 'context' | 'messages'>): number =>
  estimateTokens(req.system + req.context + req.messages.map((m) => m.content).join(''));

export const statusKind = (status: number): ProviderErrorKind =>
  status === 429 || status >= 500 ? 'busy' : 'other';
