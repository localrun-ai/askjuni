import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { ReaderFetcher, readerFromEnv } from '../src/adapters/reader-fetcher.ts';
import type { PolicyFetcher } from '../src/core/ports.ts';

// A stand-in for the reader service.
const seen: { auth?: string; body: any }[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: {} };
const server = createServer(async (req: IncomingMessage, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  seen.push({ auth: req.headers.authorization, body: JSON.parse(raw || '{}') });
  res.writeHead(reply.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(reply.body));
});
let base = '';
before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const fallback = (): PolicyFetcher & { calls: number } => {
  const f = { calls: 0, fetch: async (url: string) => (f.calls++, { ok: true as const, text: 'from the fallback', finalUrl: url }) };
  return f;
};

test('pages come from the reader, with links and the discovery hint passed along', async () => {
  seen.length = 0;
  reply = { status: 200, body: { ok: true, url: 'https://a.test/', finalUrl: 'https://www.a.test/', text: 'We keep data.', links: [{ url: 'https://www.a.test/privacy', text: 'Privacy' }, { url: 'https://www.a.test/terms' }, { bad: 1 }], ms: 40 } };
  const fb = fallback();
  const r = await new ReaderFetcher({ url: `${base}/`, token: 'secret' }, fb).fetch('https://a.test/', undefined, { discover: true });
  assert.deepEqual(r, { ok: true, text: 'We keep data.', finalUrl: 'https://www.a.test/', links: [{ url: 'https://www.a.test/privacy', text: 'Privacy' }, { url: 'https://www.a.test/terms', text: '' }] });
  assert.equal(seen[0].auth, 'Bearer secret');
  assert.deepEqual(seen[0].body, { url: 'https://a.test/', discover: true });
  assert.equal(fb.calls, 0);
});

test('a page the reader could not read stays unread, it is not fetched a second way', async () => {
  reply = { status: 200, body: { ok: false, url: 'https://a.test/x', reason: 'HTTP 403', ms: 30 } };
  const fb = fallback();
  assert.deepEqual(await new ReaderFetcher({ url: base, token: 't' }, fb).fetch('https://a.test/x'), { ok: false, reason: 'HTTP 403' });
  assert.equal(fb.calls, 0);
});

test('when the reader is down, refuses the token or answers nonsense, pages are read in-process', async () => {
  for (const r of [{ status: 401, body: { error: 'unauthorised' } }, { status: 500, body: {} }, { status: 200, body: 'nonsense' }]) {
    reply = r;
    const fb = fallback();
    const got = await new ReaderFetcher({ url: base, token: 't' }, fb).fetch('https://a.test/p');
    assert.ok(got.ok && got.text === 'from the fallback');
    assert.equal(fb.calls, 1);
  }
  const fb = fallback();
  const down = await new ReaderFetcher({ url: 'http://127.0.0.1:1', token: 't' }, fb).fetch('https://a.test/p');
  assert.ok(down.ok && down.text === 'from the fallback');
});

test('the reader is used only when both its address and token are set', () => {
  assert.equal(readerFromEnv({}), undefined);
  assert.equal(readerFromEnv({ ASKJUNI_READER_URL: 'http://127.0.0.1:8791' }), undefined);
  assert.deepEqual(readerFromEnv({ ASKJUNI_READER_URL: 'http://127.0.0.1:8791', ASKJUNI_READER_TOKEN: 'x' }), { url: 'http://127.0.0.1:8791', token: 'x' });
});
