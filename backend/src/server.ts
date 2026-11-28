import { HttpPolicyFetcher } from './adapters/http-fetcher.ts';
import { MemoryStore } from './adapters/memory-store.ts';
import { PgPolicyArchive, PgReportStore, createPool } from './adapters/postgres.ts';
import { TieredStore, connectRedis } from './adapters/redis.ts';
import { ExplainService } from './core/explain.ts';
import type { PolicyArchive, ReportStore } from './core/ports.ts';
import { SchemaLLMClient, llmConfigFromEnv } from './llm/client.ts';
import { createRestServer } from './transports/rest.ts';

// Storage is chosen by environment: nothing set means memory only (fine for trying it out).
let store: ReportStore = new MemoryStore();
let archive: PolicyArchive | undefined;
if (process.env.ASKJUNI_DATABASE_URL) {
  const pool = createPool();
  const durable = new PgReportStore(pool);
  archive = new PgPolicyArchive(pool);
  store = durable;
  if (process.env.ASKJUNI_REDIS_URL) {
    try {
      store = new TieredStore(await connectRedis(), durable);
    } catch {
      console.warn('Redis is not reachable; using Postgres only.');
    }
  }
}

const service = new ExplainService({
  promptChars: process.env.ASKJUNI_PROMPT_CHARS ? Number(process.env.ASKJUNI_PROMPT_CHARS) : undefined,
  llm: new SchemaLLMClient(llmConfigFromEnv()),
  fetcher: new HttpPolicyFetcher(),
  store,
  archive,
});
const port = Number(process.env.PORT ?? 4330);
const allowedOrigins = (process.env.ASKJUNI_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
createRestServer(service, { allowedOrigins }).listen(port, '127.0.0.1', () => console.log(`AskJuni API on http://127.0.0.1:${port}`));
