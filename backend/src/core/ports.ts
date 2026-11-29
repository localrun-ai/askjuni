import type { PageLink } from './discover.ts';

/** The only thing the core needs from a language model. Providers live behind it in src/llm. */
export interface LLMClient {
  /** Optional name of the provider and model. It is part of the cache key. */
  readonly id?: string;
  /** Returns the model's JSON reply. Implementations handle provider formats, retries and parsing. */
  completeJson(input: {
    system: string;
    user: string;
    signal?: AbortSignal;
  }): Promise<unknown>;
}

export interface FetchOptions {
  /** The page is a home page being searched for policy links: the reader may also look in the site's sitemap. */
  discover?: boolean;
}

export interface PolicyFetcher {
  fetch(url: string, signal?: AbortSignal, opts?: FetchOptions): Promise<{ ok: true; text: string; finalUrl: string; links?: PageLink[] } | { ok: false; reason: string }>;
}

/** Durable store and cache for reports. Memory now; Postgres and Redis behind the same interface later. */
export interface ReportStore {
  get(key: string): Promise<string | undefined>;
  put(key: string, value: string): Promise<void>;
}

/** Keeps a timeline of what each policy URL said, so changes can be compared later. Best effort, never blocks an answer. */
export interface PolicyArchive {
  record(input: { url: string; finalUrl: string; text: string }): Promise<{ hash: string }>;
}

export interface Clock {
  now(): Date;
}
