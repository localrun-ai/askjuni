import { SseParser } from './sse.ts';
import type { ExplainEvent } from '../../backend/src/core/types.ts';

const DEFAULT_API = 'http://127.0.0.1:4322';

async function apiUrl(): Promise<string> {
  const { apiUrl } = await chrome.storage.sync.get('apiUrl');
  return typeof apiUrl === 'string' && apiUrl ? apiUrl.replace(/\/$/, '') : DEFAULT_API;
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tab.id, { type: 'askjuni:run' });
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'explain') return;
  port.onMessage.addListener(async (req) => {
    const abort = new AbortController();
    port.onDisconnect.addListener(() => abort.abort());
    const send = (ev: ExplainEvent) => port.postMessage(ev);
    try {
      const res = await fetch(`${await apiUrl()}/v1/explain/stream`, { method: 'POST', body: JSON.stringify(req), signal: abort.signal });
      if (!res.ok || !res.body) return send({ type: 'failed', code: 'internal', message: `The service answered ${res.status}.` });
      const parser = new SseParser();
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const ev of parser.push(value)) send(ev as ExplainEvent);
      }
    } catch (e) {
      if (!abort.signal.aborted) send({ type: 'failed', code: 'internal', message: 'Could not reach the AskJuni service.' });
    }
  });
});
