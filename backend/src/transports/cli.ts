// Transport: command line. Reads a notice as JSON from a file or stdin and prints the events.
// Other transports (REST, MCP, A2A, WebSocket) are siblings of this file and call the same ExplainService.
import { readFileSync } from 'node:fs';
import { HttpPolicyFetcher } from '../adapters/http-fetcher.ts';
import { MemoryStore } from '../adapters/memory-store.ts';
import { ExplainService } from '../core/explain.ts';
import type { ExplainRequest } from '../core/types.ts';
import { SchemaLLMClient, llmConfigFromEnv } from '../llm/client.ts';

const file = process.argv[2];
if (!file) {
  console.error('Usage: npm run cli -- notice.json   (JSON: {"notice": {...}, "language": "en"})');
  process.exit(2);
}
const req = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8')) as ExplainRequest;
const service = new ExplainService({ llm: new SchemaLLMClient(llmConfigFromEnv()), fetcher: new HttpPolicyFetcher(), store: new MemoryStore() });

for await (const event of service.explain(req)) {
  console.log(JSON.stringify(event, null, 2));
}
