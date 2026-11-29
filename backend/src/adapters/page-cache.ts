import { createHash } from 'node:crypto';
import type { FetchOptions, PolicyFetcher } from '../core/ports.ts';

type FetchResult = Awaited<ReturnType<PolicyFetcher['fetch']>>;

/** The part of a key-value store the page cache needs. A Redis client fits, and so does MemoryKV. */
export interface KeyValue {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts: { EX: number }): Promise<unknown>;
}

/** How long a page that was read is reused before it is read again. */
export const DEFAULT_PAGE_TTL_SECONDS = 6 * 3600;

/** A small in-process store with lifetimes, for running without Redis. Oldest entries go first when it is full. */
export class MemoryKV implements KeyValue {
  private readonly data = new Map<string, { value: string; expires: number }>();
  constructor(
    private readonly maxEntries = 500,
    private readonly now: () => number = Date.now,
  ) {}

  async get(key: string) {
    const hit = this.data.get(key);
    if (!hit) return null;
    if (hit.expires <= this.now()) {
      this.data.delete(key);
      return null;
    }
    return hit.value;
  }

  async set(key: string, value: string, opts: { EX: number }) {
    this.data.delete(key);
    this.data.set(key, { value, expires: this.now() + opts.EX * 1000 });
    while (this.data.size > this.maxEntries) this.data.delete(this.data.keys().next().value!);
  }
}

/**
 * Remembers pages that were read for a few hours, so a repeat check skips the network and goes straight to the saved
 * report. The report key still covers the exact text, so when a page is read again after its lifetime and has
 * changed, a new explanation is made. Only successful reads are remembered. A cache outage just means reading again.
 */
export class CachedFetcher implements PolicyFetcher {
  constructor(
    private readonly inner: PolicyFetcher,
    private readonly kv: KeyValue,
    private readonly ttlSeconds = DEFAULT_PAGE_TTL_SECONDS,
    private readonly prefix = 'askjuni:page:',
  ) {}

  async fetch(url: string, signal?: AbortSignal, opts?: FetchOptions): Promise<FetchResult> {
    // A discovery read can carry extra links from the sitemap, so it is remembered apart from a plain read.
    const key = this.prefix + createHash('sha256').update(`${opts?.discover ? 'discover ' : ''}${url}`).digest('hex');
    try {
      const hit = await this.kv.get(key);
      if (hit) return JSON.parse(hit) as FetchResult;
    } catch {
      /* read it again */
    }
    const res = await this.inner.fetch(url, signal, opts);
    if (res.ok) await this.kv.set(key, JSON.stringify(res), { EX: this.ttlSeconds }).catch(() => undefined);
    return res;
  }
}
