import { MemoryStore } from './adapters/memory-store.ts';
import { policyFetcherFromEnv } from './adapters/render-fetcher.ts';
import { PgPolicyArchive, PgReportStore, createPool, pruneReports } from './adapters/postgres.ts';
import { TieredStore, connectRedis } from './adapters/redis.ts';
import { ExplainService } from './core/explain.ts';
import type { PolicyArchive, ReportStore } from './core/ports.ts';
import { SchemaLLMClient, llmConfigFromEnv } from './llm/client.ts';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRestServer } from './transports/rest.ts';

// Storage is chosen by environment: nothing set means memory only (fine for trying it out).
let store: ReportStore = new MemoryStore();
let archive: PolicyArchive | undefined;
if (process.env.ASKJUNI_DATABASE_URL) {
  const pool = createPool();
  const durable = new PgReportStore(pool);
  archive = new PgPolicyArchive(pool);
  store = durable;
  // Retention: expired reports are deleted now and then once a day. Policy versions are kept.
  const prune = () => pruneReports(pool).then((n) => n && console.log(`Pruned ${n} expired report(s).`)).catch(() => undefined);
  void prune();
  setInterval(prune, 24 * 3600 * 1000).unref();
  if (process.env.ASKJUNI_REDIS_URL) {
    try {
      store = new TieredStore(await connectRedis(), durable);
    } catch {
      console.warn('Redis is not reachable; using Postgres only.');
    }
  }
}

const llm = new SchemaLLMClient(llmConfigFromEnv());
console.log(`Model: ${llm.id}`); // names the provider and model only, never a key
// Pages that need JavaScript are read by an optional headless browser renderer (for example renderd).
const { fetcher, renderer } = policyFetcherFromEnv();
console.log(`Renderer: ${renderer ? renderer.url : 'off'}`);
const service = new ExplainService({
  promptChars: process.env.ASKJUNI_PROMPT_CHARS ? Number(process.env.ASKJUNI_PROMPT_CHARS) : undefined,
  llm,
  fetcher,
  store,
  archive,
});
const port = Number(process.env.PORT ?? 4330);
const allowedOrigins = (process.env.ASKJUNI_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
// The built website (web/dist) is served from the same address when it exists.
const staticDir = fileURLToPath(new URL('../../web/dist/', import.meta.url));
createRestServer(service, { allowedOrigins, staticDir: existsSync(staticDir) ? staticDir : undefined, maxConcurrent: Number(process.env.ASKJUNI_MAX_CONCURRENT ?? 2) }).listen(port, '127.0.0.1', () => console.log(`AskJuni API on http://127.0.0.1:${port}`));
