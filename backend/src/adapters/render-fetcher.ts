import type { PolicyFetcher } from '../core/ports.ts';
import { HttpPolicyFetcher } from './http-fetcher.ts';

type FetchResult = Awaited<ReturnType<PolicyFetcher['fetch']>>;

/** Below this many characters of readable text, a page is treated as a shell that needs JavaScript. */
export const THIN_TEXT = 800;

export interface RendererConfig {
  /** Base address of a renderer that speaks POST /v1/render, for example renderd on 127.0.0.1:8790. */
  url: string;
  token: string;
  /** Milliseconds before giving up on one render. */
  timeoutMs?: number;
}

/**
 * Reads pages with the plain fetcher first, which takes a fraction of a second. Only when a page comes back with
 * almost no text (a JavaScript shell) does it ask a headless browser renderer for the visible text, which takes a
 * few seconds. Failed fetches (403, 404, private addresses) are never retried in a browser: a site that refuses
 * automated reads stays unread.
 *
 * The renderer keeps the browser inside the page's own site (`authorised_domain` is used as that boundary) and
 * returns visible text only. Links still come from the plain fetch.
 */
export class RenderFallbackFetcher implements PolicyFetcher {
  constructor(
    private readonly primary: PolicyFetcher,
    private readonly renderer: RendererConfig,
  ) {}

  async fetch(url: string, signal?: AbortSignal): Promise<FetchResult> {
    const plain = await this.primary.fetch(url, signal);
    if (!plain.ok || plain.text.trim().length >= THIN_TEXT || signal?.aborted) return plain;
    const rendered = await this.render(plain.finalUrl, signal);
    if (!rendered || rendered.text.trim().length <= plain.text.trim().length) return plain;
    return { ok: true, text: rendered.text, finalUrl: rendered.url || plain.finalUrl, links: plain.links };
  }

  private async render(url: string, signal?: AbortSignal): Promise<{ url: string; text: string } | undefined> {
    try {
      const timeout = AbortSignal.timeout(this.renderer.timeoutMs ?? 30_000);
      const res = await fetch(`${this.renderer.url.replace(/\/+$/, '')}/v1/render`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.renderer.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ url, authorised_domain: new URL(url).hostname, max_pages: 1 }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (!res.ok) return undefined;
      const body = (await res.json()) as { pages?: { url?: string; text?: string }[] };
      const page = body.pages?.[0];
      return page && typeof page.text === 'string' ? { url: String(page.url ?? ''), text: page.text } : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Builds the renderer settings from ASKJUNI_RENDER_URL and ASKJUNI_RENDER_TOKEN, or nothing when either is missing. */
export function rendererFromEnv(env: NodeJS.ProcessEnv = process.env): RendererConfig | undefined {
  const url = env.ASKJUNI_RENDER_URL?.trim();
  const token = env.ASKJUNI_RENDER_TOKEN?.trim();
  if (!url || !token) return undefined;
  return { url, token, timeoutMs: env.ASKJUNI_RENDER_TIMEOUT_MS ? Number(env.ASKJUNI_RENDER_TIMEOUT_MS) : undefined };
}

/** The plain fetcher, with the renderer fallback when one is configured. Used by the server and the CLI. */
export function policyFetcherFromEnv(env: NodeJS.ProcessEnv = process.env): { fetcher: PolicyFetcher; renderer?: RendererConfig } {
  const renderer = rendererFromEnv(env);
  return { fetcher: renderer ? new RenderFallbackFetcher(new HttpPolicyFetcher(), renderer) : new HttpPolicyFetcher(), renderer };
}
