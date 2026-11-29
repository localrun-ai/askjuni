import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LANGUAGES } from '../../backend/src/core/languages.ts';
import { soundsReassuring } from '../../backend/src/core/wording.ts';
import { COPIES, copyFor } from '../src/copy.ts';

/** Every piece of text in a language, with functions called on sample numbers and nested lists flattened. */
const texts = (lang: (typeof LANGUAGES)[number]) => {
  const out: [string, string][] = [];
  const walk = (key: string, v: unknown) => {
    if (typeof v === 'string') out.push([key, v]);
    else if (typeof v === 'function') for (const args of [[1, 1], [3, 2]]) out.push([key, (v as (a: number, b: number) => string)(args[0], args[1])]);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(`${key}.${k}`, x);
  };
  walk(lang, COPIES[lang]);
  return out;
};

test('every language has every piece of overlay text, and none of it reassures', () => {
  const keys = Object.keys(COPIES.en).sort();
  for (const lang of LANGUAGES) {
    assert.deepEqual(Object.keys(COPIES[lang]).sort(), keys, `${lang} keys`);
    assert.deepEqual(Object.keys(COPIES[lang].questions).sort(), Object.keys(COPIES.en.questions).sort(), `${lang} questions`);
    assert.deepEqual(Object.keys(COPIES[lang].rules).sort(), Object.keys(COPIES.en.rules).sort(), `${lang} rules`);
    for (const t of [COPIES[lang].outOf, COPIES[lang].howWeGot, COPIES[lang].checkedOf, COPIES[lang].partial]) assert.match(t, /\{n\}/, `${lang}: ${t}`);
    assert.match(COPIES[lang].pointsAria, /\{word\}.*\{n\}|\{n\}.*\{word\}/, `${lang} pointsAria`);
    assert.match(COPIES[lang].rulesTag, /\{v\}/, `${lang} rulesTag`);
    for (const [key, text] of texts(lang)) {
      assert.ok(text.trim().length > 0, `${lang}.${key} is empty`);
      assert.ok(!soundsReassuring(text, lang), `${lang}.${key} reassures: ${text}`);
    }
    assert.ok(COPIES[lang].description.length <= 132, `${lang} description is over the store limit`); // Chrome's limit
  }
});

test('counts appear in the sentences that need them', () => {
  for (const lang of LANGUAGES) {
    assert.match(COPIES[lang].readMessageAnd(7), /7/, lang);
    const sent = COPIES[lang].sent(4, 9);
    assert.ok(sent.includes('4') && sent.includes('9'), lang);
  }
});

test('the overlay speaks the visitor\'s language and falls back to English', async () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  const g = globalThis as any;
  Object.assign(g, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node });
  Object.defineProperty(g, 'navigator', { value: { language: 'ko' }, configurable: true }); // an unsupported language
  const { Overlay } = await import('../src/overlay.ts');
  const noop = { onPick() {}, onPaste() {}, onClose() {} };
  const de = new Overlay(noop, { open: true, language: 'de-AT' });
  de.showError();
  assert.match(de.shadow.textContent ?? '', new RegExp(COPIES.de.errorTitle));
  const fallback = new Overlay(noop, { open: true });
  fallback.showError();
  assert.match(fallback.shadow.textContent ?? '', new RegExp(COPIES.en.errorTitle));
  assert.equal(copyFor('pt-BR'), COPIES.pt);
});
