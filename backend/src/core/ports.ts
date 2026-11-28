import type { PageLink } from './discover.ts';

/** The only thing the core needs from a language model. Providers live behind it in src/llm. */
export interface LLMClient {
  /** Returns the model's JSON reply. Implementations handle provider formats, retries and parsing. */
  completeJson(input: {
    system: string;
    user: string;
    signal?: AbortSignal;
  }): Promise<unknown>;
}

export interface PolicyFetcher {
  fetch(url: string, signal?: AbortSignal): Promise<{ ok: true; text: string; finalUrl: string; links?: PageLink[] } | { ok: false; reason: string }>;
}

/** Durable store and cache for reports. Memory now; Postgres and Redis behind the same interface later. */
export interface ReportStore {
  get(key: string): Promise<string | undefined>;
  put(key: string, value: string): Promise<void>;
}

export interface Clock {
  now(): Date;
}
