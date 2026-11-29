import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { RenderFallbackFetcher, THIN_TEXT, rendererFromEnv } from '../src/adapters/render-fetcher.ts';
import type { PolicyFetcher } from '../src/core/ports.ts';

// A stand-in for renderd: records each request and answers with whatever the test sets.
const seen: { auth?: string; body: any }[] = [];
let reply: { status: number; body: unknown } = { status: 200, body: { pages: [] } };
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

const plain = (result: Awaited<ReturnType<PolicyFetcher['fetch']>>): PolicyFetcher & { calls: number } => {
  const f = { calls: 0, fetch: async () => (f.calls++, result) };
  return f;
};
const shell = { ok: true as const, text: 'Loading...', finalUrl: 'https://www.js.test/privacy', links: [{ url: '/terms', text: 'Terms' }] };
const longText = 'We collect your name and email. '.repeat(40);

test('a page with enough text is used as it is, without the renderer', async () => {
  seen.length = 0;
  const f = new RenderFallbackFetcher(plain({ ok: true, text: longText, finalUrl: 'https://a.test/p' }), { url: base, token: 't' });
  const r = await f.fetch('https://a.test/p');
  assert.ok(r.ok && r.text === longText);
  assert.equal(seen.length, 0);
});

test('a JavaScript shell is rendered: visible text replaces it, links from the plain page stay', async () => {
  seen.length = 0;
  reply = { status: 200, body: { pages: [{ url: 'https://www.js.test/privacy', text: longText }] } };
  const f = new RenderFallbackFetcher(plain(shell), { url: `${base}/`, token: 'secret' });
  const r = await f.fetch('https://js.test/privacy');
  assert.ok(r.ok);
  assert.equal(r.text, longText);
  assert.equal(r.finalUrl, 'https://www.js.test/privacy');
  assert.deepEqual(r.links, shell.links);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].auth, 'Bearer secret');
  // The browser is kept to the page's own site and reads one page.
  assert.deepEqual(seen[0].body, { url: 'https://www.js.test/privacy', authorised_domain: 'www.js.test', max_pages: 1 });
});

test('a failed or empty render keeps the plain result', async () => {
  for (const r of [{ status: 422, body: { error: 'render_failed' } }, { status: 200, body: { pages: [{ url: 'x', text: '' }] } }, { status: 200, body: 'nonsense' }]) {
    reply = r;
    const got = await new RenderFallbackFetcher(plain(shell), { url: base, token: 't' }).fetch(shell.finalUrl);
    assert.deepEqual(got, shell);
  }
  const unreachable = await new RenderFallbackFetcher(plain(shell), { url: 'http://127.0.0.1:1', token: 't' }).fetch(shell.finalUrl);
  assert.deepEqual(unreachable, shell);
});

test('a refused page (403, 404, private address) is never retried in a browser', async () => {
  seen.length = 0;
  for (const reason of ['HTTP 403', 'HTTP 404', 'address not allowed']) {
    const r = await new RenderFallbackFetcher(plain({ ok: false, reason }), { url: base, token: 't' }).fetch('https://a.test/p');
    assert.deepEqual(r, { ok: false, reason });
  }
  assert.equal(seen.length, 0);
});

test('a slow renderer is given up on and the plain result is kept', async () => {
  const slow = createServer(() => undefined); // never answers
  await new Promise<void>((r) => slow.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(slow.address() as AddressInfo).port}`;
  const started = Date.now();
  const r = await new RenderFallbackFetcher(plain(shell), { url, token: 't', timeoutMs: 200 }).fetch(shell.finalUrl);
  assert.deepEqual(r, shell);
  assert.ok(Date.now() - started < 2000);
  slow.closeAllConnections();
  slow.close();
});

test('the renderer is on only when both its address and token are set', () => {
  assert.equal(rendererFromEnv({}), undefined);
  assert.equal(rendererFromEnv({ ASKJUNI_RENDER_URL: 'http://127.0.0.1:8790' }), undefined);
  assert.deepEqual(rendererFromEnv({ ASKJUNI_RENDER_URL: 'http://127.0.0.1:8790', ASKJUNI_RENDER_TOKEN: 'x' }), { url: 'http://127.0.0.1:8790', token: 'x', timeoutMs: undefined });
  assert.ok(THIN_TEXT > 'Loading...'.length);
});
