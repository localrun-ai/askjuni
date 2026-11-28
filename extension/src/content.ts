import { candidateFromPaste, findNotices, type Candidate } from './detect.ts';
import { Overlay } from './overlay.ts';
import type { ExplainEvent } from '../../backend/src/core/types.ts';

let overlay: Overlay | undefined;

function run(c: Candidate) {
  const language = (navigator.language || 'en').split('-')[0];
  overlay!.showSending(c);
  const port = chrome.runtime.connect({ name: 'explain' });
  port.onMessage.addListener((ev: ExplainEvent) => overlay?.update(ev, language));
  port.onDisconnect.addListener(() => void chrome.runtime.lastError);
  port.postMessage({ notice: { text: c.text, choices: c.choices, policyLinks: c.policyLinks, pageUrl: location.href }, language });
}

function start() {
  overlay?.close();
  overlay = new Overlay({
    onPick: run,
    onPaste: (t) => run(candidateFromPaste(t, location.href)),
    onClose: () => {
      overlay?.close();
      overlay = undefined;
    },
  });
  const found = findNotices(document);
  if (found.length === 1) run(found[0]);
  else if (found.length > 1) overlay.showPicker(found);
  else overlay.showPaste('No consent prompt was found on this page. Paste its wording to get an explanation.');
}

chrome.runtime.onMessage.addListener((m) => {
  if (m?.type === 'askjuni:run') start();
});
