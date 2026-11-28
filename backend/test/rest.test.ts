import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { ExplainService } from '../src/core/explain.ts';
import { createRestServer } from '../src/transports/rest.ts';

const service = new ExplainService({
  llm: { completeJson: async () => ({ summary: 'x', findings: [], openQuestions: [] }) },
  fetcher: { fetch: async () => ({ ok: false, reason: 'no' }) },
});
const body = JSON.stringify({ notice: { text: 'We use cookies.', choices: ['OK'], policyLinks: [] }, language: 'en' });

async function withServer(fn: (base: string) => Promise<void>, ratePerMinute = 30) {
  const s = createRestServer(service, { ratePerMinute, allowedOrigins: ['chrome-extension://abc'] });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  try {
    await fn(`http://127.0.0.1:${(s.address() as AddressInfo).port}`);
  } finally {
    s.close();
  }
}

test('POST /v1/explain returns the explanation', () =>
  withServer(async (base) => {
    const r = await fetch(`${base}/v1/explain`, { method: 'POST', body });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).scope, 'notice-only');
  }));

test('the stream endpoint sends events', () =>
  withServer(async (base) => {
    const r = await fetch(`${base}/v1/explain/stream`, { method: 'POST', body });
    assert.match(r.headers.get('content-type')!, /event-stream/);
    const text = await r.text();
    assert.match(text, /event: started/);
    assert.match(text, /event: completed/);
  }));

test('bad input gets 400, unknown paths 404, floods 429', () =>
  withServer(async (base) => {
    assert.equal((await fetch(`${base}/v1/explain`, { method: 'POST', body: '{nope' })).status, 400);
    assert.equal((await fetch(`${base}/v1/explain`, { method: 'POST', body: JSON.stringify({ notice: { text: '', choices: [], policyLinks: [] }, language: 'en' }) })).status, 400);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
    assert.equal((await fetch(`${base}/v1/explain`, { method: 'POST', body })).status, 429);
  }, 2));

test('CORS only for allowed origins', () =>
  withServer(async (base) => {
    const ok = await fetch(`${base}/v1/explain`, { method: 'POST', body, headers: { origin: 'chrome-extension://abc' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'chrome-extension://abc');
    const other = await fetch(`${base}/v1/explain`, { method: 'POST', body, headers: { origin: 'https://evil.test' } });
    assert.equal(other.headers.get('access-control-allow-origin'), null);
  }));
