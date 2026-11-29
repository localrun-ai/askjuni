import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { LANGUAGES } from '../../backend/src/core/languages.ts';
import { soundsReassuring } from '../../backend/src/core/wording.ts';
import { COPIES, copyFor } from '../src/copy.ts';

const texts = (lang: (typeof LANGUAGES)[number]) => {
  const c = COPIES[lang];
  return Object.entries(c).flatMap(([key, v]) =>
    typeof v === 'function' ? [[key, (v as (a: number, b: number) => string)(1, 1)], [key, (v as (a: number, b: number) => string)(3, 2)]] : typeof v === 'object' ? Object.entries(v) : [[key, v]],
  ) as [string, string][];
};

test('every language has every piece of overlay text, and none of it reassures', () => {
  const keys = Object.keys(COPIES.en).sort();
  for (const lang of LANGUAGES) {
    assert.deepEqual(Object.keys(COPIES[lang]).sort(), keys, `${lang} keys`);
    assert.deepEqual(Object.keys(COPIES[lang].questions).sort(), Object.keys(COPIES.en.questions).sort(), `${lang} questions`);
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
