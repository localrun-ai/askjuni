import { createClient } from 'redis';
import type { ReportStore } from '../core/ports.ts';

/** The small part of a Redis client this project uses, so tests can fake it. */
export interface RedisClient {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts: { EX: number }): Promise<unknown>;
  quit(): Promise<unknown>;
}

export async function connectRedis(url = process.env.ASKJUNI_REDIS_URL): Promise<RedisClient> {
  const c = createClient({ url, socket: { reconnectStrategy: false } });
  c.on('error', () => undefined); // a cache outage must never break answers
  await c.connect();
  return c as unknown as RedisClient;
}

/**
 * Redis in front of a durable store. Read: Redis, then the durable store (and refill Redis).
 * Write: durable store first, then Redis with a lifetime. If Redis is down, answers still come from the durable store.
 */
export class TieredStore implements ReportStore {
  constructor(
    private readonly redis: RedisClient,
    private readonly durable: ReportStore,
    private readonly ttlSeconds = 24 * 3600,
    private readonly prefix = 'askjuni:',
  ) {}

  async get(key: string) {
    try {
      const hit = await this.redis.get(this.prefix + key);
      if (hit) return hit;
    } catch {
      /* fall through to the durable store */
    }
    const value = await this.durable.get(key);
    if (value) await this.redis.set(this.prefix + key, value, { EX: this.ttlSeconds }).catch(() => undefined);
    return value;
  }

  async put(key: string, value: string) {
    await this.durable.put(key, value);
    await this.redis.set(this.prefix + key, value, { EX: this.ttlSeconds }).catch(() => undefined);
  }
}
