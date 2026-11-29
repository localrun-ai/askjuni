import assert from 'node:assert/strict';
import { NONE } from './helpers.ts';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { PgPolicyArchive, PgReportStore, pruneReports } from '../src/adapters/postgres.ts';
import { TieredStore, type RedisClient } from '../src/adapters/redis.ts';
import { ExplainService } from '../src/core/explain.ts';
import { migrate } from '../src/db/migrate.ts';
import type { PolicyFetcher } from '../src/core/ports.ts';

// Integration tests need a local Postgres database named askjuni_test. They skip when it is not reachable,
// unless ASKJUNI_REQUIRE_TEST_DB is set (as in CI), where a missing database is a failure.
const pool = new pg.Pool({ connectionString: process.env.ASKJUNI_TEST_DATABASE_URL ?? 'postgres:///askjuni_test', max: 2 });
let up = false;
before(async () => {
  try {
    await pool.query('SELECT 1');
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await migrate(pool);
    up = true;
  } catch (err) {
    if (process.env.ASKJUNI_REQUIRE_TEST_DB) throw err;
    up = false;
  }
});
after(() => pool.end());

const fakeRedis = (down = false): RedisClient & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => (down ? Promise.reject(new Error('down')) : (data.get(k) ?? null)),
    set: async (k, v) => (down ? Promise.reject(new Error('down')) : void data.set(k, v)),
    quit: async () => undefined,
  };
};

test('the archive stores identical wording once and keeps every observation', { skip: false }, async (t) => {
  if (!up) return t.skip('no test database');
  const a = new PgPolicyArchive(pool);
  await a.record({ url: 'https://x.test/p', finalUrl: 'https://x.test/p', text: 'We keep data 30 days.' });
  await a.record({ url: 'https://x.test/p', finalUrl: 'https://x.test/p', text: 'We keep data 90 days.' });
  await a.record({ url: 'https://x.test/p', finalUrl: 'https://x.test/p', text: 'We keep data 30 days.' }); // wording restored
  assert.equal((await pool.query('SELECT count(*)::int n FROM policy_documents')).rows[0].n, 2);
  assert.equal((await pool.query('SELECT count(*)::int n FROM policy_observations')).rows[0].n, 3);
});

test('reports survive a Redis restart: Postgres answers and refills Redis', async (t) => {
  if (!up) return t.skip('no test database');
  const durable = new PgReportStore(pool);
  const r1 = fakeRedis();
  await new TieredStore(r1, durable).put('k1', JSON.stringify({ a: 1 }));
  assert.ok(r1.data.has('askjuni:k1'));
  const r2 = fakeRedis(); // a fresh, empty Redis
  const tiered = new TieredStore(r2, durable);
  assert.equal(await tiered.get('k1'), JSON.stringify({ a: 1 }));
  assert.ok(r2.data.has('askjuni:k1'));
  // Redis down: still answered from Postgres
  assert.equal(await new TieredStore(fakeRedis(true), durable).get('k1'), JSON.stringify({ a: 1 }));
});

test('a changed policy produces a new explanation instead of the cached one', async (t) => {
  if (!up) return t.skip('no test database');
  let version = 'We keep your selfie for 30 days.';
  const fetcher: PolicyFetcher = { fetch: async (url) => ({ ok: true, text: version, finalUrl: url }) };
  let calls = 0;
  const llm = {
    completeJson: async () => {
      calls++;
      return { summary: `v${calls}`, findings: NONE, openQuestions: [] };
    },
  };
  const s = new ExplainService({ llm, fetcher, store: new PgReportStore(pool), archive: new PgPolicyArchive(pool) });
  const req = { notice: { text: 'We check your ID.', choices: ['OK'], policyLinks: ['https://x.test/policy'] }, language: 'en' };
  const first = await s.explainOnce(req);
  const again = await s.explainOnce(req);
  assert.equal(calls, 1);
  assert.equal(again.summary, first.summary);
  version = 'We keep your selfie for 90 days.';
  const changed = await s.explainOnce(req);
  assert.equal(calls, 2);
  assert.notEqual(changed.summary, first.summary);
});

test('expired reports are not served, are pruned, and are replaced by a fresh one', async (t) => {
  if (!up) return t.skip('no test database');
  const store = new PgReportStore(pool, 90);
  await store.put('old', JSON.stringify({ v: 1 }));
  await store.put('fresh', JSON.stringify({ v: 2 }));
  await pool.query("UPDATE reports SET created_at = now() - interval '91 days' WHERE key = 'old'");
  assert.equal(await store.get('old'), undefined);
  assert.equal(await store.get('fresh'), JSON.stringify({ v: 2 }));
  assert.equal(await pruneReports(pool, 90), 1);
  await store.put('old', JSON.stringify({ v: 3 })); // regenerated after expiry
  assert.equal(await store.get('old'), JSON.stringify({ v: 3 }));
});

test('an unchanged policy is not logged again within a day, a changed one always is', async (t) => {
  if (!up) return t.skip('no test database');
  const a = new PgPolicyArchive(pool);
  const same = { url: 'https://y.test/p', finalUrl: 'https://y.test/p', text: 'Same wording.' };
  await a.record(same);
  await a.record(same);
  await a.record(same);
  await a.record({ ...same, text: 'Changed wording.' });
  const n = (await pool.query("SELECT count(*)::int n FROM policy_observations WHERE final_url = 'https://y.test/p'")).rows[0].n;
  assert.equal(n, 2);
});
