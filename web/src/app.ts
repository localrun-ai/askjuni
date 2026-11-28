import { Overlay } from '../../extension/src/overlay.ts';
import { SseParser } from '../../extension/src/sse.ts';
import type { ExplainEvent } from '../../backend/src/core/types.ts';

const form = document.getElementById('form') as HTMLFormElement;
const input = document.getElementById('url') as HTMLInputElement;
const go = document.getElementById('go') as HTMLButtonElement;
const problem = document.getElementById('problem') as HTMLElement;
const result = document.getElementById('result') as HTMLElement;

const language = (navigator.language || 'en').split('-')[0];
const API = location.protocol === 'file:' ? 'http://127.0.0.1:4322' : '';
let overlay: Overlay | undefined;
let abort: AbortController | undefined;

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
  if (!looksLikeAddress(value)) return say('Paste a website address, like example.com');

  abort?.abort();
  abort = new AbortController();
  overlay?.close();
  result.replaceChildren();
  overlay = new Overlay({ onPick() {}, onPaste() {}, onClose() {} }, { mount: result });
  overlay.showChecking('Only the website address you pasted.');
  go.disabled = true;
  try {
    const res = await fetch(`${API}/v1/check-site/stream`, { method: 'POST', body: JSON.stringify({ url: value, language }), signal: abort.signal });
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => ({}));
      overlay.close();
      return say(res.status === 400 ? (body.message ?? 'That does not look like a website address.') : res.status === 503 ? (body.message ?? 'AskJuni is busy. Please try again in a minute.') : 'Something went wrong. Please try again.');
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
      say('I could not reach AskJuni. Please try again.');
    }
  } finally {
    go.disabled = false;
  }
});
