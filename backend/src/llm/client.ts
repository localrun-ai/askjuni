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
  /**
   * openai-compatible only. Models such as Qwen3 "think" before answering by default, which roughly doubles the
   * time of a check without better answers here. Off unless set to true.
   */
  thinking?: boolean;
}

/** The usual variable name each vendor's own tools use. They are used when ASKJUNI_LLM_API_KEY is not set. */
const VENDOR_KEY: Record<string, string> = { openai: 'OPENAI_API_KEY', claude: 'ANTHROPIC_API_KEY', mistral: 'MISTRAL_API_KEY', deepseek: 'DEEPSEEK_API_KEY' };

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LLMConfig {
  const provider = env.ASKJUNI_LLM_PROVIDER ?? 'openai-compatible';
  return {
    provider,
    model: env.ASKJUNI_LLM_MODEL,
    apiKey: env.ASKJUNI_LLM_API_KEY || (VENDOR_KEY[provider] ? env[VENDOR_KEY[provider]] : undefined),
    endpoint: env.ASKJUNI_LLM_ENDPOINT,
    maxTokens: env.ASKJUNI_LLM_MAX_TOKENS ? Number(env.ASKJUNI_LLM_MAX_TOKENS) : undefined,
    thinking: /^(1|on|true|yes)$/i.test(env.ASKJUNI_LLM_THINKING ?? ''),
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
  const copy = structuredClone(s);
  // New model names appear all the time. The schema's list is only a hint, so any name the person configures is accepted.
  if (cfg.model && !copy.models.available.includes(cfg.model)) copy.models.available.push(cfg.model);
  return copy;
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

/**
 * The reply text. Newer Claude models answer with several content blocks and the first may not be text, so text
 * blocks are picked out by type. Other providers use the schema's own path.
 */
export function replyText(ctx: { extractTextResponse(b: unknown): string }, body: any): string {
  if (Array.isArray(body?.content)) {
    const text = body.content.filter((b: any) => b?.type === 'text' && typeof b.text === 'string').map((b: any) => b.text).join('\n');
    if (text) return text;
  }
  return ctx.extractTextResponse(body);
}

/** One fresh GeneralContext per call, because the hyni context is stateful. */
export class SchemaLLMClient implements LLMClient {
  /** Names the provider and model, so cached answers from one model are never served as another's. */
  readonly id: string;

  constructor(
    private readonly cfg: LLMConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    const schema = schemaFor(cfg); // fail at startup, not on the first request
    this.id = `${cfg.provider}:${cfg.model ?? schema.models?.default ?? 'default'}`;
  }

  async completeJson(input: { system: string; user: string; signal?: AbortSignal }): Promise<unknown> {
    // Some newer models reject a temperature setting, and some servers reject template settings. If a provider
    // says so, try again without them.
    let withTemperature = true;
    let withTemplateKwargs = this.cfg.provider === 'openai-compatible' && !this.cfg.thinking;
    for (let attempt = 0; attempt < 3; attempt++) {
      const ctx = new GeneralContext(schemaFor(this.cfg));
      if (this.cfg.apiKey) ctx.setApiKey(this.cfg.apiKey);
      if (this.cfg.model) ctx.setModel(this.cfg.model);
      ctx.setParameter('max_tokens', this.cfg.maxTokens ?? 1500);
      if (withTemperature) ctx.setParameter('temperature', 0);
      ctx.setSystemMessage(input.system).addUserMessage(input.user);
      const request = ctx.buildRequest();
      if (!withTemperature) {
        delete request.temperature;
        delete request.top_p;
      }
      // llama.cpp and vLLM pass this to the chat template; Qwen3 then answers without a thinking phase.
      if (withTemplateKwargs) request.chat_template_kwargs = { enable_thinking: false };

      const res = await this.fetchImpl(ctx.getEndpoint(), {
        method: 'POST',
        headers: Object.fromEntries(ctx.getHeaders()),
        body: JSON.stringify(request),
        signal: input.signal,
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return parseJsonReply(replyText(ctx, body));

      let detail = '';
      try {
        detail = ctx.extractError(body);
      } catch {
        /* the provider's error body has another shape */
      }
      if (!detail || /failed to parse/i.test(detail)) detail = JSON.stringify(body).slice(0, 200);
      if (withTemperature && res.status === 400 && /temperature|top_p/i.test(detail)) {
        withTemperature = false;
        continue;
      }
      if (withTemplateKwargs && res.status === 400 && /chat_template_kwargs|enable_thinking/i.test(detail)) {
        withTemplateKwargs = false;
        continue;
      }
      throw new Error(`Model request failed (${res.status}${res.status === 402 ? ', payment required: check the provider account has credit' : ''}): ${detail}`);
    }
    throw new Error('Model request failed.');
  }
}
