import { candidateFromPaste, findNotices, type Candidate } from './detect.ts';
import { Overlay } from './overlay.ts';
import { resolveLanguage } from '../../backend/src/core/languages.ts';
import { installFont } from './font.ts';
import type { ExplainEvent } from '../../backend/src/core/types.ts';

// The toolbar click injects this file every time. The guard keeps one listener, one overlay and one request
// no matter how many times it is clicked.
const GUARD = '__askjuniContentInstalled';

function install() {
  // One of the supported languages, so the overlay and the explanation use the same one.
  const language = resolveLanguage(navigator.language);
  let overlay: Overlay | undefined;
  let port: chrome.runtime.Port | undefined;

  function stop() {
    port?.disconnect(); // tells the background to stop the request
    port = undefined;
  }

  function close() {
    stop();
    overlay?.close();
    overlay = undefined;
  }

  function run(c: Candidate) {
    stop();
    overlay!.showSending(c);
    const p = chrome.runtime.connect({ name: 'explain' });
    port = p;
    p.onMessage.addListener((ev: ExplainEvent) => {
      if (port === p) overlay?.update(ev, language);
    });
    p.onDisconnect.addListener(() => void chrome.runtime.lastError);
    p.postMessage({ notice: { text: c.text, choices: c.choices, policyLinks: c.policyLinks, pageUrl: location.href }, language });
  }

  function start() {
    installFont();
    close(); // a second click starts over in the same place, it never adds another window
    overlay = new Overlay({ onPick: run, onPaste: (t) => run(candidateFromPaste(t, location.href)), onClose: close }, { language });
    const found = findNotices(document);
    if (found.length === 1) run(found[0]);
    else if (found.length > 1) overlay.showPicker(found);
    else overlay.showPaste();
  }

  chrome.runtime.onMessage.addListener((m) => {
    if (m?.type === 'askjuni:run') start();
  });
}

const g = globalThis as unknown as Record<string, boolean>;
if (!g[GUARD]) {
  g[GUARD] = true;
  install();
}
