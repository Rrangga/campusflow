/** Penyedia tiap mode dibaca dari env (docs/PATCH_AI_PROVIDER.md). */
import { isLocalDev, type Env } from '../../config/env.js';

export type AiMode = 'fast' | 'deep';

export interface ModeConfig {
  provider: 'anthropic' | 'openai_compat' | 'stub';
  model: string;
  baseUrl: string;
  apiKey: string;
  /** Biaya dianggap 0; pagar harian seluruh aplikasi berlaku. */
  free: boolean;
  appDailyRequests: number;
}

function configured(env: Env, mode: AiMode): ModeConfig | null {
  const [provider, model, alias, baseUrl, key, free, appDailyRequests] =
    mode === 'fast'
      ? ([
          env.AI_FAST_PROVIDER,
          env.AI_FAST_MODEL,
          env.AI_MODEL_FAST,
          env.AI_FAST_BASE_URL,
          env.AI_FAST_API_KEY,
          env.AI_FAST_FREE,
          env.AI_FAST_APP_DAILY_REQUESTS,
        ] as const)
      : ([
          env.AI_DEEP_PROVIDER,
          env.AI_DEEP_MODEL,
          env.AI_MODEL_DEEP,
          env.AI_DEEP_BASE_URL,
          env.AI_DEEP_API_KEY,
          env.AI_DEEP_FREE,
          env.AI_DEEP_APP_DAILY_REQUESTS,
        ] as const);
  if (provider === 'anthropic')
    return env.ANTHROPIC_API_KEY
      ? {
          provider,
          model: model || alias,
          baseUrl: '',
          apiKey: env.ANTHROPIC_API_KEY,
          free: false, // API Anthropic selalu berbayar; biayanya harus tetap tercatat
          appDailyRequests,
        }
      : null;
  return model && baseUrl && key ? { provider, model, baseUrl, apiKey: key, free, appDailyRequests } : null;
}

/** null = mode tidak tersedia. Tanpa satu pun penyedia di dev lokal, keduanya memakai stub. */
export function aiConfig(env: Env): Record<AiMode, ModeConfig | null> {
  const config = { fast: configured(env, 'fast'), deep: configured(env, 'deep') };
  if (config.fast || config.deep || !isLocalDev(env)) return config;
  const stub: ModeConfig = {
    provider: 'stub',
    model: 'stub',
    baseUrl: '',
    apiKey: '',
    free: true,
    appDailyRequests: 10_000,
  };
  return { fast: stub, deep: stub };
}

/** Bentuk yang dilaporkan `/api/meta`. */
export function aiModes(env: Env): Record<AiMode, boolean> {
  const { fast, deep } = aiConfig(env);
  return { fast: fast !== null, deep: deep !== null };
}

/** Mode berpenyedia `openai_compat` yang isiannya belum lengkap (untuk peringatan saat start). */
export function incompleteModes(env: Env): AiMode[] {
  const { fast, deep } = { fast: configured(env, 'fast'), deep: configured(env, 'deep') };
  return [
    ...(env.AI_FAST_PROVIDER === 'openai_compat' && !fast ? (['fast'] as const) : []),
    ...(env.AI_DEEP_PROVIDER === 'openai_compat' && !deep ? (['deep'] as const) : []),
  ];
}

const KNOWN_HOSTS: Record<string, string> = {
  'api.groq.com': 'Groq',
  'api.cerebras.ai': 'Cerebras',
  'openrouter.ai': 'OpenRouter',
  'generativelanguage.googleapis.com': 'Google Gemini',
};

/** Nama penyedia untuk halaman privasi, sesuai konfigurasi yang benar-benar aktif. */
export function providerName(c: ModeConfig): string {
  if (c.provider === 'anthropic') return 'Anthropic';
  if (c.provider === 'stub') return 'tiruan pengembangan (tidak ada data yang dikirim)';
  const host = new URL(c.baseUrl).hostname;
  return KNOWN_HOSTS[host] ? `${KNOWN_HOSTS[host]} (${host})` : host;
}
