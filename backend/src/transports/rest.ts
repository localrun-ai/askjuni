// Transport: REST and server sent events. Maps HTTP to ExplainService and back, with no logic of its own.
//   POST /v1/explain          -> final Explanation as JSON
//   POST /v1/explain/stream   -> text/event-stream of ExplainEvent
//   POST /v1/check-site       -> same, from {url, language}: a pasted site or policy address
//   POST /v1/check-site/stream
//   GET  /*                   -> the website, when a static folder is given
//   GET  /healthz
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { ExplainError, type ExplainService } from '../core/explain.ts';
import { languageFromAcceptHeader } from '../core/languages.ts';
import { requestFromUrl } from '../core/site.ts';
import type { ExplainRequest } from '../core/types.ts';

export interface RestOptions {
  maxBodyBytes?: number;
  /** Requests per minute per client address. */
  ratePerMinute?: number;
  /** Allowed browser origins, for example the extension's chrome-extension:// origin. Empty means none. */
  allowedOrigins?: string[];
  /** Analyses that may run at once. Extra requests get a plain "busy" answer instead of queueing for minutes. */
  maxConcurrent?: number;
  /** Folder with the built website, served on GET. */
  staticDir?: string;
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2' };

const STATUS: Record<string, number> = { 'invalid-request': 400, cancelled: 499, 'model-error': 502, internal: 500 };

export function createRestServer(service: ExplainService, opts: RestOptions = {}): Server {
  const maxBody = opts.maxBodyBytes ?? 64 * 1024;
  const limit = opts.ratePerMinute ?? 30;
  const hits = new Map<string, { n: number; reset: number }>();
  const maxConcurrent = opts.maxConcurrent ?? 2;
  let running = 0;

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
      if (req.method === 'GET' && opts.staticDir) return serveStatic(req, res, opts.staticDir);
      const path = req.url ?? '';
      const isSite = path === '/v1/check-site' || path === '/v1/check-site/stream';
      const isStream = path.endsWith('/stream');
      if (req.method !== 'POST' || !(isSite || path === '/v1/explain' || path === '/v1/explain/stream')) return send(res, 404, { error: 'not-found' }, origin);
      if (rateLimited(clientAddress(req))) return send(res, 429, { error: 'rate-limited' }, origin);

      const raw = (await readJson(req)) as ExplainRequest & { url?: string };
      const body: ExplainRequest = isSite ? requestFromUrl(raw?.url as string, typeof raw?.language === 'string' ? raw.language : 'en') : raw;
      if (running >= maxConcurrent) return send(res, 503, { error: 'busy', message: 'AskJuni is busy reading other pages. Please try again in a minute.' }, origin);
      running++;
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      try {
        if (!isStream) {
          const explanation = await service.explainOnce(body, abort.signal);
          return send(res, 200, explanation, origin);
        }
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', ...cors(origin) });
        for await (const event of service.explain(body, abort.signal)) {
          res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        }
        res.end();
      } finally {
        running--;
      }
    } catch (e) {
      if (e instanceof ExplainError) return send(res, STATUS[e.code] ?? 500, { error: e.code, message: e.message }, origin);
      if (!res.headersSent) send(res, 500, { error: 'internal' }, origin);
      else res.end();
    }
  });
}

function serveStatic(req: IncomingMessage, res: ServerResponse, dir: string) {
  const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
  // The home page comes in the visitor's language straight away, with no redirect. /en/, /es/, ... always give one language.
  const lang = urlPath === '/' ? languageFromAcceptHeader(req.headers['accept-language']) : undefined;
  const page = lang && lang !== 'en' && existsSync(join(dir, lang, 'index.html')) ? `${lang}/index.html` : 'index.html';
  let file = normalize(join(dir, urlPath === '/' ? page : urlPath));
  if (!file.startsWith(normalize(dir))) {
    res.writeHead(403);
    return void res.end();
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return void res.end('Not found');
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache', ...(lang ? { vary: 'accept-language' } : {}) });
  res.end(readFileSync(file));
}

/**
 * The visitor's address for rate limiting. Behind the Cloudflare tunnel every request arrives from the local
 * tunnel process, so the real address is in CF-Connecting-IP. That header is trusted only when the request came
 * from the local machine, because anyone else could write it themselves.
 */
export function clientAddress(req: IncomingMessage): string {
  const peer = req.socket.remoteAddress ?? 'unknown';
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  const cf = req.headers['cf-connecting-ip'];
  return local && typeof cf === 'string' && cf.length < 64 ? cf : peer;
}
