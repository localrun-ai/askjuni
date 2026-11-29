import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExplainService } from '../src/core/explain.ts';
import type { PolicyFetcher } from '../src/core/ports.ts';
import { bandFor, pointsFromFacts, scoreFindings, type ScoreInput } from '../src/core/score.ts';
import { QUESTIONS, type QuestionId } from '../src/core/types.ts';

const all = (facts: Record<QuestionId, unknown>, quotes = 1): ScoreInput[] =>
  QUESTIONS.map((q) => ({ question: q, status: 'stated', verifiedQuotes: quotes, facts: facts[q], answered: true }));

const best = { collected: { detail: 'specific' }, use: { purposes: 'named', ads: false, adsOptOut: false }, shared: { recipients: 'named', forAds: false, optOut: false }, retention: { rule: 'period' }, choices: { sayNo: true, delete: true } };

test('each rule gives 2, 1 or 0 points from the facts', () => {
  assert.equal(pointsFromFacts('collected', { detail: 'Specific' })?.points, 2);
  assert.equal(pointsFromFacts('collected', { detail: 'vague' })?.points, 1);
  assert.equal(pointsFromFacts('use', { purposes: 'named', ads: false })?.points, 2);
  assert.equal(pointsFromFacts('use', { purposes: 'general', ads: false })?.points, 1);
  assert.equal(pointsFromFacts('use', { purposes: 'named', ads: true, adsOptOut: true })?.points, 1);
  assert.deepEqual(pointsFromFacts('use', { purposes: 'named', ads: true, adsOptOut: false }), { points: 0, adsWithoutChoice: true });
  assert.equal(pointsFromFacts('shared', { recipients: 'named', forAds: false })?.points, 2);
  assert.equal(pointsFromFacts('shared', { recipients: 'categories', forAds: false })?.points, 1);
  assert.equal(pointsFromFacts('shared', { recipients: 'named', forAds: 'true', optOut: true })?.points, 1);
  assert.equal(pointsFromFacts('shared', { recipients: 'vague', forAds: false })?.points, 0);
  assert.equal(pointsFromFacts('retention', { rule: 'period' })?.points, 2);
  assert.equal(pointsFromFacts('retention', { rule: 'as-needed' })?.points, 1);
  assert.equal(pointsFromFacts('choices', { sayNo: true, delete: false })?.points, 1);
  assert.equal(pointsFromFacts('choices', { sayNo: false, delete: false })?.points, 0);
  // Facts wrapped in the question's name, as models often write them, count the same.
  assert.equal(pointsFromFacts('collected', { collected: { detail: 'specific' } })?.points, 2);
  assert.deepEqual(pointsFromFacts('use', { use: { purposes: 'named', ads: true, adsOptOut: false } }), { points: 0, adsWithoutChoice: true });
  // Missing or made-up facts give no points at all.
  assert.equal(pointsFromFacts('retention', { rule: 'forever-ish' }), null);
  assert.equal(pointsFromFacts('use', {}), null);
  assert.equal(pointsFromFacts('choices', undefined), null);
});

test('all good answers make 10, and the bands follow the published edges', () => {
  const s = scoreFindings(all(best), true);
  assert.deepEqual([s.value, s.band, s.checked, s.coverage, s.rules], [10, 'very-good', 5, 'full', '0.1']);
  assert.deepEqual([2, 2.1, 4, 4.1, 6, 6.1, 8, 8.1].map(bandFor), ['be-careful', 'not-great', 'not-great', 'mixed', 'mixed', 'fairly-good', 'fairly-good', 'very-good']);
});

test('no checked quote, no points', () => {
  const s = scoreFindings(all(best, 0), true);
  assert.equal(s.checked, 0);
  assert.equal(s.value, null);
  assert.equal(s.coverage, 'low');
});

test('"they do not say" scores 0 only when the documents were read in full', () => {
  const inputs = all(best);
  inputs[3] = { question: 'retention', status: 'not-addressed', verifiedQuotes: 0, facts: {}, answered: true };
  assert.equal(scoreFindings(inputs, true).points.retention, 0);
  assert.equal(scoreFindings(inputs, true).value, 8);
  const partly = scoreFindings(inputs, false);
  assert.equal(partly.points.retention, null);
  assert.equal(partly.checked, 4);
  assert.equal(partly.value, 10); // 8 of 8 checked points
});

test('a question the model skipped is not checked, and three checked questions make a partial score', () => {
  const inputs = all(best).map((i, n) => (n < 2 ? { ...i, answered: false } : i));
  const s = scoreFindings(inputs, true);
  assert.deepEqual([s.checked, s.coverage, s.value], [3, 'partial', 10]);
});

test('using or sharing for ads with no way to say no caps the score at 4', () => {
  const s = scoreFindings(all({ ...best, use: { purposes: 'named', ads: true, adsOptOut: false } }), true);
  assert.equal(s.points.use, 0);
  assert.deepEqual(s.cap, { value: 4, reason: 'ads-without-choice' });
  assert.equal(s.value, 4); // 8 of 10 before the cap
  assert.equal(s.band, 'not-great');
  // Already below the cap: no cap note.
  const low = scoreFindings(all({ ...best, use: { purposes: 'named', ads: true, adsOptOut: false }, collected: { detail: 'vague' }, shared: { recipients: 'categories', forAds: false }, retention: { rule: 'as-needed' }, choices: { sayNo: false, delete: false } }), true);
  assert.equal(low.value, 3);
  assert.equal(low.cap, undefined);
});

test('a full check returns the score with the explanation; the quick first result has none', async () => {
  const fetcher: PolicyFetcher = { fetch: async (url) => ({ ok: true, text: 'We keep your selfie for 30 days.', finalUrl: url }) };
  const reply = {
    summary: 'They keep your selfie.',
    findings: QUESTIONS.map((q) => ({ question: q, status: 'stated', answer: 'ok', citations: [{ documentId: 'policy-1', quote: 'keep your selfie for 30 days' }], facts: (best as Record<string, unknown>)[q] })),
    openQuestions: [],
  };
  const events = [];
  for await (const e of new ExplainService({ llm: { completeJson: async () => reply }, fetcher }).explain({ notice: { text: 'We check your ID.', choices: [], policyLinks: ['https://x.test/p'] }, language: 'en' })) events.push(e);
  const provisional = events.find((e) => e.type === 'provisional');
  const done = events.find((e) => e.type === 'completed');
  assert.ok(provisional && provisional.type === 'provisional' && !provisional.explanation.score);
  assert.ok(done && done.type === 'completed');
  assert.equal(done.explanation.score?.value, 10);
});
