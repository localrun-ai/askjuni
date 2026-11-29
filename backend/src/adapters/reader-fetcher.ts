import type { PageLink } from '../core/discover.ts';
import type { FetchOptions, PolicyFetcher } from '../core/ports.ts';
import { HttpPolicyFetcher } from './http-fetcher.ts';

type FetchResult = Awaited<ReturnType<PolicyFetcher['fetch']>>;

export interface ReaderConfig {
  /** Base address of the reader service (reader/ in this repository), for example http://127.0.0.1:8791. */
  url: string;
  token: string;
  timeoutMs?: number;
}

/**
 * Reads pages through the reader service: a hardened fetcher, charset-aware text cleaning, a warm headless browser
 * for pages that need JavaScript, and sitemap discovery for home pages without policy links. When the reader is
 * down or misconfigured, pages are read in-process by the fallback instead, so a check never fails because of it.
 * A page the reader could not read (404, 403, private address) is reported as unread, never read again elsewhere.
 */
export class ReaderFetcher implements PolicyFetcher {
  private lastWarning = 0;

  constructor(
    private readonly reader: ReaderConfig,
    private readonly fallback: PolicyFetcher,
  ) {}

  async fetch(url: string, signal?: AbortSignal, opts?: FetchOptions): Promise<FetchResult> {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(this.reader.timeoutMs ?? 30_000);
      res = await fetch(`${this.reader.url.replace(/\/+$/, '')}/v1/read`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.reader.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ url, discover: !!opts?.discover }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (e) {
      if (signal?.aborted) return { ok: false, reason: 'cancelled' };
      return this.useFallback(url, signal, opts, e instanceof Error ? e.message : 'unreachable');
    }
    const body = (await res.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (!res.ok || !body || typeof body.ok !== 'boolean') return this.useFallback(url, signal, opts, `HTTP ${res.status}`);
    if (!body.ok) return { ok: false, reason: String(body.reason ?? 'unreadable') };
    const links: PageLink[] = Array.isArray(body.links)
      ? body.links.filter((l): l is { url: string; text?: string } => !!l && typeof l.url === 'string').map((l) => ({ url: l.url, text: String(l.text ?? '') }))
      : [];
    return { ok: true, text: String(body.text ?? ''), finalUrl: typeof body.finalUrl === 'string' && body.finalUrl ? body.finalUrl : url, links };
  }

  private useFallback(url: string, signal: AbortSignal | undefined, opts: FetchOptions | undefined, why: string) {
    if (Date.now() - this.lastWarning > 60_000) {
      this.lastWarning = Date.now();
      console.warn(`Reader not usable (${why}); reading pages in-process for now.`);
    }
    return this.fallback.fetch(url, signal, opts);
  }
}

/** The reader settings from ASKJUNI_READER_URL and ASKJUNI_READER_TOKEN, or nothing when either is missing. */
export function readerFromEnv(env: NodeJS.ProcessEnv = process.env): ReaderConfig | undefined {
  const url = env.ASKJUNI_READER_URL?.trim();
  const token = env.ASKJUNI_READER_TOKEN?.trim();
  return url && token ? { url, token } : undefined;
}

/** The reader when one is configured, with the in-process fetcher behind it; otherwise the in-process fetcher alone. */
export function policyFetcherFromEnv(env: NodeJS.ProcessEnv = process.env): { fetcher: PolicyFetcher; reader?: ReaderConfig } {
  const reader = readerFromEnv(env);
  const plain = new HttpPolicyFetcher();
  return { fetcher: reader ? new ReaderFetcher(reader, plain) : plain, reader };
}
