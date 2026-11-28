// Transport: REST and server sent events. Maps HTTP to ExplainService and back, with no logic of its own.
//   POST /v1/explain          -> final Explanation as JSON
//   POST /v1/explain/stream   -> text/event-stream of ExplainEvent
//   GET  /healthz
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { ExplainError, type ExplainService } from '../core/explain.ts';
import type { ExplainRequest } from '../core/types.ts';

export interface RestOptions {
  maxBodyBytes?: number;
  /** Requests per minute per client address. */
  ratePerMinute?: number;
  /** Allowed browser origins, for example the extension's chrome-extension:// origin. Empty means none. */
  allowedOrigins?: string[];
}

const STATUS: Record<string, number> = { 'invalid-request': 400, cancelled: 499, 'model-error': 502, internal: 500 };

export function createRestServer(service: ExplainService, opts: RestOptions = {}): Server {
  const maxBody = opts.maxBodyBytes ?? 64 * 1024;
  const limit = opts.ratePerMinute ?? 30;
  const hits = new Map<string, { n: number; reset: number }>();

  function rateLimited(addr: string): boolean {
    const now = Date.now();
    const h = hits.get(addr);
    if (!h || h.reset < now) {
      hits.set(addr, { n: 1, reset: now + 60_000 });
      return false;
    }
    return ++h.n > limit;
  }

  function send(res: ServerResponse, code: number, body: unknown, origin?: string) {
    res.writeHead(code, { 'content-type': 'application/json', ...cors(origin) });
    res.end(JSON.stringify(body));
  }

  function cors(origin?: string): Record<string, string> {
    if (origin && opts.allowedOrigins?.includes(origin)) {
      return { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
    }
    return {};
  }

  async function readJson(req: IncomingMessage): Promise<unknown> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const c of req) {
      size += (c as Buffer).length;
      if (size > maxBody) throw new ExplainError('invalid-request', 'Request body too large.');
      chunks.push(c as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new ExplainError('invalid-request', 'Body must be JSON.');
    }
  }

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, cors(origin));
        return void res.end();
      }
      if (req.method === 'GET' && req.url === '/healthz') return send(res, 200, { ok: true });
      if (req.method !== 'POST' || (req.url !== '/v1/explain' && req.url !== '/v1/explain/stream')) return send(res, 404, { error: 'not-found' }, origin);
      if (rateLimited(req.socket.remoteAddress ?? 'unknown')) return send(res, 429, { error: 'rate-limited' }, origin);

      const body = (await readJson(req)) as ExplainRequest;
      const abort = new AbortController();
      res.on('close', () => abort.abort());

      if (req.url === '/v1/explain') {
        const explanation = await service.explainOnce(body, abort.signal);
        return send(res, 200, explanation, origin);
      }

      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...cors(origin) });
      for await (const event of service.explain(body, abort.signal)) {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      res.end();
    } catch (e) {
      if (e instanceof ExplainError) return send(res, STATUS[e.code] ?? 500, { error: e.code, message: e.message }, origin);
      if (!res.headersSent) send(res, 500, { error: 'internal' }, origin);
      else res.end();
    }
  });
}
