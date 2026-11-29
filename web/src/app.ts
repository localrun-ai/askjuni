import { Overlay } from '../../extension/src/overlay.ts';
import { SseParser } from '../../extension/src/sse.ts';
import type { ExplainEvent } from '../../backend/src/core/types.ts';
import { resolveLanguage } from '../../backend/src/core/languages.ts';
import strings from './strings.json';

const form = document.getElementById('form') as HTMLFormElement;
const input = document.getElementById('url') as HTMLInputElement;
const go = document.getElementById('go') as HTMLButtonElement;
const problem = document.getElementById('problem') as HTMLElement;
const result = document.getElementById('result') as HTMLElement;

// The page's own language (each language has its own page), so the page, the overlay and the answer all match.
const language = resolveLanguage(document.documentElement.lang);
const t = strings[language];
const API = location.protocol === 'file:' ? 'http://127.0.0.1:4322' : '';
let overlay: Overlay | undefined;
let abort: AbortController | undefined;

// Text size: one scale for the page and the result (the overlay reads --aj-scale too). Remembered on this device only.
const sizeButtons = [...document.querySelectorAll<HTMLButtonElement>('.size button')];
function setScale(scale: string, remember: boolean) {
  document.documentElement.style.setProperty('--aj-scale', scale);
  for (const b of sizeButtons) b.setAttribute('aria-pressed', String(b.dataset.scale === scale));
  if (remember) {
    try {
      localStorage.setItem('askjuni-text-size', scale);
    } catch {
      /* private mode: the choice lasts for this page only */
    }
  }
}
setScale(getComputedStyle(document.documentElement).getPropertyValue('--aj-scale').trim() || '1', false);
for (const b of sizeButtons) b.addEventListener('click', () => setScale(b.dataset.scale ?? '1', true));

function say(message: string) {
  problem.textContent = message;
  problem.hidden = !message;
}

function looksLikeAddress(v: string): boolean {
  const t = v.trim();
  return t.length > 3 && !/\s/.test(t) && /\./.test(t);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  say('');
  const value = input.value.trim();
  if (!looksLikeAddress(value)) return say(t.notAddress);

  abort?.abort();
  abort = new AbortController();
  overlay?.close();
  result.replaceChildren();
  overlay = new Overlay({ onPick() {}, onPaste() {}, onClose() {} }, { mount: result, language });
  overlay.showChecking(t.sentSite);
  go.disabled = true;
  try {
    const res = await fetch(`${API}/v1/check-site/stream`, { method: 'POST', body: JSON.stringify({ url: value, language }), signal: abort.signal });
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => ({}));
      overlay.close();
      // The server's own reasons are in English, so other languages get the general sentence.
      if (res.status === 400) return say(language === 'en' && body.message ? body.message : t.badAddress);
      return say(res.status === 503 ? t.busy : t.failed);
    }
    const parser = new SseParser();
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      for (const ev of parser.push(chunk)) overlay.update(ev as ExplainEvent, language);
    }
  } catch (err) {
    if (!abort.signal.aborted) {
      overlay?.close();
      say(t.unreachable);
    }
  } finally {
    go.disabled = false;
  }
});
