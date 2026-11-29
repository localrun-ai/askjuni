import assert from 'node:assert/strict';
import { NONE } from './helpers.ts';
import { test } from 'node:test';
import { MemoryStore } from '../src/adapters/memory-store.ts';
import { ExplainError, ExplainService, resolveQuestion } from '../src/core/explain.ts';
import type { LLMClient, PolicyFetcher } from '../src/core/ports.ts';
import type { ExplainEvent, ExplainRequest } from '../src/core/types.ts';
import { CLEAN_RESULT } from '../src/core/wording.ts';

const POLICY = 'We keep your selfie for 30 days. Our verification provider compares it with your ID photo.';
const req = (links: string[] = []): ExplainRequest => ({
  notice: { text: 'We check your ID and a selfie.', choices: ['Accept', 'Decline'], policyLinks: links },
  language: 'en',
});

const full = (quote: string, docId = 'policy-1') => ({
  summary: 'The provider compares your selfie with your ID.',
  findings: ['collected', 'use', 'shared', 'retention', 'choices'].map((q) => ({
    question: q,
    status: 'stated',
    answer: 'ok',
    citations: [{ documentId: docId, quote }],
  })),
  openQuestions: [],
});

const llmReturning = (value: unknown, calls = { n: 0 }): LLMClient => ({
  async completeJson() {
    calls.n++;
    return value;
  },
});
const fetcher = (ok = true): PolicyFetcher => ({
  async fetch(url) {
    return ok ? { ok: true, text: POLICY, finalUrl: url } : { ok: false, reason: 'HTTP 404' };
  },
});
async function collect(it: AsyncIterable<ExplainEvent>) {
  const out: ExplainEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

test('verified quotes stay and a clean result uses the fixed phrase', async () => {
  const s = new ExplainService({ llm: llmReturning(full('keep your selfie for 30 days')), fetcher: fetcher() });
  const ex = await s.explainOnce(req(['https://x.test/policy']));
  assert.equal(ex.scope, 'notice-and-policies');
  assert.ok(ex.findings.every((f) => f.status === 'stated' && f.citations.length === 1));
  assert.ok(ex.summary.endsWith(CLEAN_RESULT));
  assert.deepEqual(ex.openQuestions, []);
});

test('a quote that is not in the document is dropped and the finding becomes unclear', async () => {
  const s = new ExplainService({ llm: llmReturning(full('we delete everything after one day')), fetcher: fetcher() });
  const ex = await s.explainOnce(req(['https://x.test/policy']));
  assert.ok(ex.findings.every((f) => f.status === 'unclear' && f.citations.length === 0));
  assert.ok(ex.openQuestions.length >= 5);
  assert.ok(!ex.summary.includes(CLEAN_RESULT));
});

test('reassuring model wording is replaced', async () => {
  const bad = { ...full('keep your selfie for 30 days'), summary: 'This is safe to accept.' };
  const ex = await new ExplainService({ llm: llmReturning(bad), fetcher: fetcher() }).explainOnce(req(['https://x.test/p']));
  assert.ok(!/safe/i.test(ex.summary.replace(CLEAN_RESULT, '')));
});

test('plain-word questions from the model are matched, and an unreadable answer fails instead of saying they do not say', async () => {
  assert.equal(resolveQuestion('What data do they collect?'), 'collected');
  assert.equal(resolveQuestion('How do they use the data?'), 'use');
  assert.equal(resolveQuestion('Do they share data with others?'), 'shared');
  assert.equal(resolveQuestion('How long do they keep the data?'), 'retention');
  assert.equal(resolveQuestion('Can I change my choices?'), 'choices');
  assert.equal(resolveQuestion('retention'), 'retention');
  assert.equal(resolveQuestion('banana'), undefined);
  const plain = full('keep your selfie for 30 days');
  const wording = ['What data do they collect?', 'How do they use the data?', 'Do they share data with others?', 'How long do they keep the data?', 'Can I change my choices?'];
  plain.findings = plain.findings.map((f, i) => ({ ...f, question: wording[i] }));
  const ex = await new ExplainService({ llm: llmReturning(plain), fetcher: fetcher() }).explainOnce(req(['https://x.test/p']));
  assert.ok(ex.findings.every((f) => f.status === 'stated'));
  const junk = { summary: 'x', findings: [{ question: 'banana', status: 'stated', answer: 'y', citations: [] }], openQuestions: [] };
  await assert.rejects(new ExplainService({ llm: llmReturning(junk), fetcher: fetcher() }).explainOnce(req()), (e: ExplainError) => e.code === 'model-error');
});

test('missing questions become open questions, and unread links are reported', async () => {
  const ex = await new ExplainService({ llm: llmReturning({ summary: 'x', findings: NONE, openQuestions: [] }), fetcher: fetcher(false) }).explainOnce(
    req(['https://x.test/gone']),
  );
  assert.equal(ex.scope, 'notice-only');
  assert.equal(ex.unreadLinks[0].reason, 'HTTP 404');
  assert.ok(ex.findings.every((f) => f.status === 'not-addressed'));
});

test('events: provisional comes before completed when links exist', async () => {
  const types = (await collect(new ExplainService({ llm: llmReturning(full('keep your selfie')), fetcher: fetcher() }).explain(req(['https://x.test/p'])))).map((e) => e.type);
  assert.deepEqual(types, ['started', 'provisional', 'policy', 'completed']);
});

test('the cache answers a repeat request without calling the model again', async () => {
  const calls = { n: 0 };
  const s = new ExplainService({ llm: llmReturning(full('keep your selfie'), calls), fetcher: fetcher(), store: new MemoryStore() });
  await s.explainOnce(req(['https://x.test/p']));
  await s.explainOnce(req(['https://x.test/p']));
  assert.equal(calls.n, 1);
});

test('invalid requests and model failures fail with a code', async () => {
  const s = new ExplainService({ llm: llmReturning({}), fetcher: fetcher() });
  await assert.rejects(s.explainOnce({ notice: { text: ' ', choices: [], policyLinks: [] }, language: 'en' }), (e: ExplainError) => e.code === 'invalid-request');
  await assert.rejects(s.explainOnce(req(['ftp://x.test/p'])), (e: ExplainError) => e.code === 'invalid-request');
  const broken: LLMClient = { completeJson: async () => { throw new Error('boom'); } };
  await assert.rejects(new ExplainService({ llm: broken, fetcher: fetcher() }).explainOnce(req()), (e: ExplainError) => e.code === 'model-error');
});

test('question and status names are matched without regard to case', async () => {
  const shouty = full('keep your selfie for 30 days');
  shouty.findings = shouty.findings.map((f) => ({ ...f, question: f.question[0].toUpperCase() + f.question.slice(1), status: 'Stated' }));
  const ex = await new ExplainService({ llm: llmReturning(shouty), fetcher: fetcher() }).explainOnce(req(['https://x.test/p']));
  assert.ok(ex.findings.every((f) => f.status === 'stated'));
});

test('long documents: an absent answer is worded as not found in the parts read', async () => {
  const long = 'Filler about our history and offices. '.repeat(900) + 'We keep your selfie for 30 days.';
  const longFetcher: PolicyFetcher = { fetch: async (url) => ({ ok: true, text: long, finalUrl: url }) };
  const ex = await new ExplainService({ llm: llmReturning({ summary: 'x', findings: NONE, openQuestions: [] }), fetcher: longFetcher, promptChars: 4000 }).explainOnce(
    req(['https://x.test/long']),
  );
  assert.ok(ex.sources.some((s) => s.excerpted));
  assert.ok(ex.findings.every((f) => f.answer.startsWith('We did not find this in the parts we read')));
  assert.ok(ex.openQuestions.every((q) => q.startsWith('We did not find this in the parts we read')));
});

test('the cache never serves one model\'s answer as another model\'s', async () => {
  const calls = { n: 0 };
  const store = new MemoryStore();
  const mk = (id: string) => new ExplainService({ llm: { id, completeJson: async () => { calls.n++; return full('keep your selfie'); } }, fetcher: fetcher(), store });
  await mk('local:a').explainOnce(req(['https://x.test/p']));
  await mk('local:a').explainOnce(req(['https://x.test/p']));
  assert.equal(calls.n, 1);
  await mk('claude:b').explainOnce(req(['https://x.test/p']));
  assert.equal(calls.n, 2);
});

const siteReq = (): ExplainRequest => ({ notice: { text: 'Privacy and cookie pages of js.test', choices: [], policyLinks: [], pageUrl: 'https://js.test/', kind: 'site' }, language: 'en' });
const PRIVACY = 'We collect personal information such as your email. We keep your selfie for 30 days.';

test('a home page with no policy links: the usual privacy address is tried and labelled as found by us', async () => {
  const asked: string[] = [];
  const f: PolicyFetcher = {
    async fetch(url) {
      asked.push(url);
      if (url === 'https://js.test/') return { ok: true, text: 'Loading...', finalUrl: url, links: [] };
      if (url === 'https://js.test/privacy') return { ok: true, text: PRIVACY, finalUrl: url };
      return { ok: false, reason: 'HTTP 404' };
    },
  };
  const ex = await new ExplainService({ llm: llmReturning(full('keep your selfie for 30 days')), fetcher: f }).explainOnce(siteReq());
  assert.deepEqual(asked, ['https://js.test/', 'https://js.test/privacy']); // fetched once, reused
  assert.deepEqual(ex.sources.filter((s) => s.kind === 'policy').map((s) => [s.url, s.discovered]), [['https://js.test/privacy', true]]);
  assert.deepEqual(ex.unreadLinks, []);
});

test('a guessed address that only repeats the home page, or is not about personal data, is not used', async () => {
  const home = 'Welcome. We build things. Privacy | Terms';
  for (const guessed of [home, 'Our privacy promise: we are great.']) {
    const asked: string[] = [];
    const f: PolicyFetcher = {
      async fetch(url) {
        asked.push(url);
        return { ok: true, text: url === 'https://js.test/' ? home : guessed, finalUrl: url, links: [] };
      },
    };
    const ex = await new ExplainService({ llm: llmReturning({ summary: 'x', findings: NONE, openQuestions: [] }), fetcher: f }).explainOnce(siteReq());
    assert.deepEqual(asked, ['https://js.test/', 'https://js.test/privacy', 'https://js.test/privacy-policy']);
    assert.ok(ex.sources.every((s) => s.kind !== 'policy'));
    assert.deepEqual(ex.unreadLinks, []);
  }
});

test('policy pages are fetched at the same time and still reported in order', async () => {
  let inFlight = 0;
  let most = 0;
  const f: PolicyFetcher = {
    async fetch(url) {
      inFlight++;
      most = Math.max(most, inFlight);
      await new Promise((r) => setTimeout(r, url.endsWith('/a') ? 30 : 5));
      inFlight--;
      return { ok: true, text: POLICY, finalUrl: url };
    },
  };
  const events = await collect(new ExplainService({ llm: llmReturning(full('keep your selfie for 30 days')), fetcher: f }).explain(req(['https://x.test/a', 'https://x.test/b', 'https://x.test/c'])));
  assert.equal(most, 3);
  assert.deepEqual(events.filter((e) => e.type === 'policy').map((e) => (e as { url: string }).url), ['https://x.test/a', 'https://x.test/b', 'https://x.test/c']);
});

test('a fetcher that throws is reported as an unread page, not a crash', async () => {
  const f: PolicyFetcher = { fetch: async () => { throw new Error('boom'); } };
  const ex = await new ExplainService({ llm: llmReturning({ summary: 'x', findings: NONE, openQuestions: [] }), fetcher: f }).explainOnce(req(['https://x.test/p']));
  assert.deepEqual(ex.unreadLinks, [{ url: 'https://x.test/p', reason: 'boom' }]);
});
