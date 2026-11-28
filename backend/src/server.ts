import { HttpPolicyFetcher } from './adapters/http-fetcher.ts';
import { MemoryStore } from './adapters/memory-store.ts';
import { ExplainService } from './core/explain.ts';
import { SchemaLLMClient, llmConfigFromEnv } from './llm/client.ts';
import { createRestServer } from './transports/rest.ts';

const service = new ExplainService({ promptChars: process.env.ASKJUNI_PROMPT_CHARS ? Number(process.env.ASKJUNI_PROMPT_CHARS) : undefined, llm: new SchemaLLMClient(llmConfigFromEnv()), fetcher: new HttpPolicyFetcher(), store: new MemoryStore() });
const port = Number(process.env.PORT ?? 4330);
const allowedOrigins = (process.env.ASKJUNI_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
createRestServer(service, { allowedOrigins }).listen(port, '127.0.0.1', () => console.log(`AskJuni API on http://127.0.0.1:${port}`));
