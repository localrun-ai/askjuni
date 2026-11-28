import { GeneralContext } from './general_context.ts';
import type { LLMClient } from '../core/ports.ts';
import openai from './schemas/openai.json' with { type: 'json' };
import claude from './schemas/claude.json' with { type: 'json' };
import deepseek from './schemas/deepseek.json' with { type: 'json' };
import mistral from './schemas/mistral.json' with { type: 'json' };

const SCHEMAS: Record<string, any> = { openai, claude, deepseek, mistral };

export interface LLMConfig {
  /** "openai" | "claude" | "deepseek" | "mistral" | "openai-compatible" (llama.cpp, vLLM, Ollama, ...) */
  provider: string;
  model?: string;
  apiKey?: string;
  /** Required for openai-compatible. Full chat completions URL, e.g. http://127.0.0.1:8080/v1/chat/completions */
  endpoint?: string;
  maxTokens?: number;
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LLMConfig {
  return {
    provider: env.ASKJUNI_LLM_PROVIDER ?? 'openai-compatible',
    model: env.ASKJUNI_LLM_MODEL,
    apiKey: env.ASKJUNI_LLM_API_KEY,
    endpoint: env.ASKJUNI_LLM_ENDPOINT,
    maxTokens: env.ASKJUNI_LLM_MAX_TOKENS ? Number(env.ASKJUNI_LLM_MAX_TOKENS) : undefined,
  };
}

function schemaFor(cfg: LLMConfig): any {
  if (cfg.provider === 'openai-compatible') {
    if (!cfg.endpoint) throw new Error('ASKJUNI_LLM_ENDPOINT is required for the openai-compatible provider.');
    const s = structuredClone(SCHEMAS.openai);
    s.provider = { name: 'openai-compatible', display_name: 'OpenAI-compatible server', version: '1.0' };
    s.api.endpoint = cfg.endpoint;
    // Local servers accept any model name and usually need no key.
    s.models = { available: [cfg.model ?? 'local'], default: cfg.model ?? 'local' };
    return s;
  }
  const s = SCHEMAS[cfg.provider];
  if (!s) throw new Error(`Unknown LLM provider "${cfg.provider}". Known: ${Object.keys(SCHEMAS).join(', ')}, openai-compatible.`);
  return structuredClone(s);
}

/** Extracts the first JSON object from a reply, tolerating code fences and surrounding prose. */
export function parseJsonReply(text: string): unknown {
  const t = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  try {
    return JSON.parse(t);
  } catch {
    /* fall through */
  }
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]);
    } catch {
      /* fall through */
    }
  }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
  throw new Error('The model reply was not JSON.');
}

/** One fresh GeneralContext per call, because the hyni context is stateful. */
export class SchemaLLMClient implements LLMClient {
  constructor(
    private readonly cfg: LLMConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    schemaFor(cfg); // fail at startup, not on the first request
  }

  async completeJson(input: { system: string; user: string; signal?: AbortSignal }): Promise<unknown> {
    const ctx = new GeneralContext(schemaFor(this.cfg));
    if (this.cfg.apiKey) ctx.setApiKey(this.cfg.apiKey);
    if (this.cfg.model) ctx.setModel(this.cfg.model);
    ctx.setParameter('max_tokens', this.cfg.maxTokens ?? 1500);
    ctx.setParameter('temperature', 0);
    ctx.setSystemMessage(input.system).addUserMessage(input.user);

    const res = await this.fetchImpl(ctx.getEndpoint(), {
      method: 'POST',
      headers: Object.fromEntries(ctx.getHeaders()),
      body: JSON.stringify(ctx.buildRequest()),
      signal: input.signal,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Model request failed (${res.status}): ${ctx.extractError(body)}`);
    return parseJsonReply(ctx.extractTextResponse(body));
  }
}
