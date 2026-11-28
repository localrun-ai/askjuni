import type { ReportStore } from '../core/ports.ts';

/** Development store. Postgres (durable) and Redis (hot cache) implement the same interface later. */
export class MemoryStore implements ReportStore {
  private readonly m = new Map<string, string>();
  async get(key: string) {
    return this.m.get(key);
  }
  async put(key: string, value: string) {
    this.m.set(key, value);
  }
}
