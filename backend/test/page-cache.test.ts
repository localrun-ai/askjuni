import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CachedFetcher, MemoryKV, type KeyValue } from '../src/adapters/page-cache.ts';
import type { PolicyFetcher } from '../src/core/ports.ts';

const counting = (ok = true): PolicyFetcher & { calls: number } => {
  const f = {
    calls: 0,
    fetch: async (url: string) => (f.calls++, ok ? { ok: true as const, text: `text of ${url}`, finalUrl: url, links: [{ url: '/privacy', text: 'Privacy' }] } : { ok: false as const, reason: 'HTTP 404' }),
  };
  return f;
};

test('a page read once is reused, links included, without reading it again', async () => {
  const inner = counting();
  const f = new CachedFetcher(inner, new MemoryKV(), 60);
  const first = await f.fetch('https://a.test/p');
  const second = await f.fetch('https://a.test/p');
  assert.deepEqual(second, first);
  assert.equal(inner.calls, 1);
  await f.fetch('https://a.test/other');
  assert.equal(inner.calls, 2);
});

test('failed reads are not remembered', async () => {
  const inner = counting(false);
  const f = new CachedFetcher(inner, new MemoryKV(), 60);
  await f.fetch('https://a.test/p');
  await f.fetch('https://a.test/p');
  assert.equal(inner.calls, 2);
});

test('a page is read again after its lifetime', async () => {
  let now = 0;
  const inner = counting();
  const f = new CachedFetcher(inner, new MemoryKV(500, () => now), 60);
  await f.fetch('https://a.test/p');
  now = 59_000;
  await f.fetch('https://a.test/p');
  assert.equal(inner.calls, 1);
  now = 61_000;
  await f.fetch('https://a.test/p');
  assert.equal(inner.calls, 2);
});

test('a broken cache only means reading the page again', async () => {
  const broken: KeyValue = { get: async () => Promise.reject(new Error('down')), set: async () => Promise.reject(new Error('down')) };
  const inner = counting();
  const r = await new CachedFetcher(inner, broken, 60).fetch('https://a.test/p');
  assert.ok(r.ok);
  assert.equal(inner.calls, 1);
});

test('the memory store drops the oldest entries when full', async () => {
  const kv = new MemoryKV(2);
  await kv.set('a', '1', { EX: 60 });
  await kv.set('b', '2', { EX: 60 });
  await kv.set('c', '3', { EX: 60 });
  assert.equal(await kv.get('a'), null);
  assert.equal(await kv.get('c'), '3');
});

test('a discovery read is remembered apart from a plain read of the same page', async () => {
  const inner = counting();
  const f = new CachedFetcher(inner, new MemoryKV(), 60);
  await f.fetch('https://a.test/');
  await f.fetch('https://a.test/', undefined, { discover: true });
  await f.fetch('https://a.test/', undefined, { discover: true });
  assert.equal(inner.calls, 2);
});
