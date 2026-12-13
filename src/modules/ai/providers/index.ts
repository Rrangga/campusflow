import type { Env } from '../../../config/env.js';
import { aiConfig, type AiMode, type ModeConfig } from '../config.js';
import { anthropicClient, anthropicProvider, type AiClient } from './anthropic.js';
import { openAiCompatProvider } from './openai-compat.js';
import { stubProvider } from './stub.js';
import type { ChatProvider } from './types.js';

export type { AiClient } from './anthropic.js';

/** Penyedia untuk tiap mode yang terkonfigurasi. `client` menggantikan SDK Anthropic di test. */
export function createProviders(env: Env, client?: AiClient): Record<AiMode, ChatProvider | null> {
  const create = (c: ModeConfig | null): ChatProvider | null => {
    if (!c) return null;
    if (c.provider === 'stub') return stubProvider;
    if (c.provider === 'openai_compat') return openAiCompatProvider(c);
    return anthropicProvider(client ?? anthropicClient(c.apiKey), c.model);
  };
  const { fast, deep } = aiConfig(env);
  return { fast: create(fast), deep: create(deep) };
}
