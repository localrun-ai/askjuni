import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NONE } from './helpers.ts';
import { ExplainService } from '../src/core/explain.ts';
import { LANGUAGES, languageFromAcceptHeader, resolveLanguage } from '../src/core/languages.ts';
import type { LLMClient, PolicyFetcher } from '../src/core/ports.ts';
import { WORDS, soundsReassuring } from '../src/core/wording.ts';

const POLICY = 'We keep your selfie for 30 days. Our verification provider compares it with your ID photo.';
const fetcher: PolicyFetcher = { fetch: async (url) => ({ ok: true, text: POLICY, finalUrl: url }) };
const replying = (value: unknown, seen: string[] = []): LLMClient => ({ completeJson: async ({ user }) => (seen.push(user), value) });
const req = (language: string) => ({ notice: { text: 'We check your ID and a selfie.', choices: ['Accept'], policyLinks: ['https://x.test/p'] }, language });
const allStated = (summary: string) => ({
  summary,
  findings: ['collected', 'use', 'shared', 'retention', 'choices'].map((question) => ({ question, status: 'stated', answer: 'ok', citations: [{ documentId: 'policy-1', quote: 'keep your selfie for 30 days' }] })),
  openQuestions: [],
});

test('browser languages map to a supported language, anything else to English', () => {
  assert.equal(resolveLanguage('pt-BR'), 'pt');
  assert.equal(resolveLanguage('zh-Hans-CN'), 'zh');
  assert.equal(resolveLanguage('DE'), 'de');
  assert.equal(resolveLanguage('ko'), 'en');
  assert.equal(resolveLanguage(undefined), 'en');
});

test('the Accept-Language header picks the best supported language in the visitor\'s order', () => {
  assert.equal(languageFromAcceptHeader('ko-KR,ko;q=0.9,ja;q=0.8,en;q=0.7'), 'ja');
  assert.equal(languageFromAcceptHeader('en;q=0.5, fr;q=0.9'), 'fr');
  assert.equal(languageFromAcceptHeader('nl,sv'), 'en');
  assert.equal(languageFromAcceptHeader(undefined), 'en');
  assert.equal(languageFromAcceptHeader('de;q=0, es'), 'es');
});

test('every language has every fixed sentence, and none of them reassures', () => {
  for (const lang of LANGUAGES) {
    const w = WORDS[lang];
    const sentences = [w.cleanResult, w.excerptNote, w.notFoundInParts, w.readBelow, w.pageOffers([]), w.pageOffers(['A', 'B']), w.theyDoNotSay('x'), w.couldNotCheck('x'), w.notFoundInPartsAbout('x'), ...Object.values(w.scope), ...Object.values(w.question)];
    for (const s of sentences) {
      assert.ok(s.trim().length > 0, `${lang} has an empty sentence`);
      assert.ok(!soundsReassuring(s, lang), `${lang} fixed sentence reassures: ${s}`);
    }
    assert.equal(Object.keys(w.question).length, 5);
  }
});

test('reassuring words are caught in each language, and similar harmless words are not', () => {
  const caught: [string, string][] = [
    ['en', 'This is safe to accept.'], ['es', 'Es seguro aceptar.'], ['pt', 'É seguro aceitar.'], ['de', 'Das ist sicher.'], ['fr', "C'est sûr."],
    ['fr', 'Il n’y a rien à craindre.'], ['zh', '这是安全的。'], ['ja', 'このサイトは安全です。'], ['hi', 'यह सुरक्षित है।'], ['es', 'This is harmless.'],
  ];
  for (const [lang, text] of caught) assert.ok(soundsReassuring(text, lang), `${lang}: ${text}`);
  const fine: [string, string][] = [['de', 'Sie beschreiben ihre Sicherheitsmaßnahmen.'], ['fr', 'Ils gardent vos données sur leurs serveurs.'], ['en', 'They keep data on secure servers.']];
  for (const [lang, text] of fine) assert.ok(!soundsReassuring(text, lang), `${lang}: ${text}`);
});

test('a German request gets German fixed sentences, and the model is told the language by name', async () => {
  const seen: string[] = [];
  const ex = await new ExplainService({ llm: replying(allStated('Sie vergleichen dein Selfie mit deinem Ausweis.'), seen), fetcher }).explainOnce(req('de-DE'));
  assert.equal(ex.language, 'de');
  assert.ok(ex.summary.endsWith(WORDS.de.cleanResult));
  assert.match(seen[0], /Language for the reply: German/);
});

test('missing answers use the request language, and Chinese sentences join without spaces', async () => {
  const ex = await new ExplainService({ llm: replying({ summary: '他们比较你的自拍和证件。', findings: [NONE[0]], openQuestions: [] }), fetcher }).explainOnce(req('zh-CN'));
  assert.ok(ex.openQuestions.includes(WORDS.zh.theyDoNotSay(WORDS.zh.question.retention)));
  const clean = await new ExplainService({ llm: replying(allStated('他们比较你的自拍和证件。')), fetcher }).explainOnce(req('zh'));
  assert.equal(clean.summary, `他们比较你的自拍和证件。${WORDS.zh.cleanResult}`);
});

test('a reassuring summary in Spanish is replaced by the neutral Spanish sentence', async () => {
  const ex = await new ExplainService({ llm: replying(allStated('Es seguro aceptar.')), fetcher }).explainOnce(req('es'));
  assert.ok(!/segur/i.test(ex.summary));
  assert.ok(ex.summary.startsWith(WORDS.es.scope['notice-and-policies']));
});

test('an unsupported language is answered in English, not half translated', async () => {
  const seen: string[] = [];
  const ex = await new ExplainService({ llm: replying({ summary: 'x', findings: NONE, openQuestions: [] }, seen), fetcher }).explainOnce(req('ko'));
  assert.equal(ex.language, 'en');
  assert.match(seen[0], /Language for the reply: English/);
});
