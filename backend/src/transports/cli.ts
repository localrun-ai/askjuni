// Transport: command line. Reads a notice as JSON from a file or stdin and prints the events.
// Other transports (REST, MCP, A2A, WebSocket) are siblings of this file and call the same ExplainService.
import { readFileSync } from 'node:fs';
import { HttpPolicyFetcher } from '../adapters/http-fetcher.ts';
import { MemoryStore } from '../adapters/memory-store.ts';
import { ExplainService } from '../core/explain.ts';
import type { ExplainRequest } from '../core/types.ts';
import { SchemaLLMClient, llmConfigFromEnv } from '../llm/client.ts';

const [mode, arg] = process.argv.slice(2);
if (!mode) {
  console.error('Usage:\n  npm run cli -- notice.json      JSON: {"notice": {...}, "language": "en"}\n  npm run cli -- --policy URL     explain one policy page\n  npm run cli -- --site URL       find the site\'s policy pages and explain them');
  process.exit(2);
}
const language = process.env.ASKJUNI_LANGUAGE ?? 'en';
let req: ExplainRequest;
if (mode === '--policy' && arg) {
  req = { notice: { text: `Policy page ${arg}`, choices: [], policyLinks: [arg] }, language };
} else if (mode === '--site' && arg) {
  req = { notice: { text: `Consent notice on ${arg} (text not captured)`, choices: [], policyLinks: [], pageUrl: arg }, language };
} else {
  req = JSON.parse(readFileSync(mode === '-' ? 0 : mode, 'utf8')) as ExplainRequest;
}
const service = new ExplainService({ promptChars: process.env.ASKJUNI_PROMPT_CHARS ? Number(process.env.ASKJUNI_PROMPT_CHARS) : undefined, llm: new SchemaLLMClient(llmConfigFromEnv()), fetcher: new HttpPolicyFetcher(), store: new MemoryStore() });

for await (const event of service.explain(req)) {
  console.log(JSON.stringify(event, null, 2));
}
