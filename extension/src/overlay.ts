import type { Candidate } from './detect.ts';
import { copyFor, type Copy } from './copy.ts';
import type { ExplainEvent, Explanation, Finding } from '../../backend/src/core/types.ts';

// The overlay lives in a shadow root so the page's CSS cannot restyle it and ours cannot leak out.

const RTL = new Set(['ar', 'he', 'fa', 'ur']);

const ICONS: Record<string, string> = {
  collected: 'M12 3v11m0 0l-4-4m4 4l4-4M4 19h16',
  use: 'M4 12h15M13 6l6 6-6 6',
  shared: 'M18 8a3 3 0 100-6 3 3 0 000 6zM6 15a3 3 0 100-6 3 3 0 000 6zM18 22a3 3 0 100-6 3 3 0 000 6zM8.6 13.5l6.8 4M15.4 6.5l-6.8 4',
  retention: 'M12 22a10 10 0 100-20 10 10 0 000 20zM12 6v6l4 2',
  choices: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M6 14v6',
};

const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.card {
  --bg: #ffffff; --ink: #14213d; --soft: #4a5775; --line: #dfe5f1; --accent: #2447c8; --accent-ink: #ffffff;
  --tint: #eef2ff; --amber-bg: #fff6e0; --amber-ink: #7a4a00; --amber-line: #f0c76a;
  position: fixed; z-index: 2147483647; right: 20px; bottom: 20px; width: min(430px, calc(100vw - 24px)); max-height: min(86vh, 760px);
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--bg); color: var(--ink); border-radius: 18px; border: 1px solid var(--line);
  box-shadow: 0 18px 50px rgba(20, 33, 61, .28), 0 2px 8px rgba(20, 33, 61, .12);
  font: 17px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
}
@media (prefers-color-scheme: dark) {
  .card { --bg: #151b2e; --ink: #eef1fa; --soft: #aab4d0; --line: #2a3452; --accent: #8fa8ff; --accent-ink: #0d1430;
    --tint: #1d2644; --amber-bg: #3a2c0c; --amber-ink: #ffd88a; --amber-line: #7a5a14; }
}
header { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 10px 20px; }
.brand { font-weight: 800; font-size: 15px; letter-spacing: .01em; color: var(--accent); }
.x { width: 40px; height: 40px; border: 0; border-radius: 10px; background: transparent; color: var(--soft); cursor: pointer; font-size: 26px; line-height: 1; }
.x:hover { background: var(--tint); }
.scroll { overflow: auto; padding: 0 20px 18px; }
  .card:focus { outline: none; }
.card.inline { position: static; width: 100%; max-height: none; box-shadow: 0 6px 24px rgba(20, 33, 61, .12); }
.card.inline .x { display: none; }
.card.inline .scroll { overflow: visible; }
button:focus-visible, summary:focus-visible, textarea:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.short { background: var(--tint); border-radius: 14px; padding: 14px 16px; margin: 0 0 14px; }
.short b { display: block; font-size: 13px; text-transform: uppercase; letter-spacing: .08em; color: var(--accent); margin-bottom: 4px; }
.short p { margin: 0; font-size: 19px; line-height: 1.4; font-weight: 600; }
.row { display: grid; grid-template-columns: 44px 1fr; gap: 12px; padding: 14px 0; border-top: 1px solid var(--line); }
.icon { width: 44px; height: 44px; border-radius: 12px; background: var(--tint); display: grid; place-items: center; color: var(--accent); }
.icon svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.row[data-status="unclear"] .icon, .row[data-status="missing"] .icon { background: var(--amber-bg); color: var(--amber-ink); }
h3 { margin: 2px 0 2px; font-size: 17px; font-weight: 800; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pill { font-size: 12px; font-weight: 700; padding: 1px 9px; border-radius: 99px; background: var(--amber-bg); color: var(--amber-ink); border: 1px solid var(--amber-line); }
.row p { margin: 0; }
.missing { color: var(--amber-ink); font-weight: 600; }
details { margin-top: 6px; }
summary { cursor: pointer; font-size: 14px; color: var(--accent); font-weight: 600; padding: 4px 0; list-style-position: inside; }
blockquote { margin: 6px 0; padding: 6px 12px; border-inline-start: 4px solid var(--line); color: var(--soft); font-size: 14.5px; line-height: 1.45; }
.notsaid { margin: 6px 0 0; padding: 14px 16px; background: var(--amber-bg); border: 1px solid var(--amber-line); border-radius: 14px; color: var(--ink); }
.notsaid b { color: var(--amber-ink); }
.notsaid ul { margin: 6px 0 0; padding-inline-start: 22px; }
.notsaid li { margin: 4px 0; }
.meta { margin-top: 14px; font-size: 14px; color: var(--soft); }
.meta a { color: var(--accent); }
.meta details { margin-top: 8px; }
.foot { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); font-size: 14px; color: var(--soft); }
.options { margin: 10px 0 0; display: flex; flex-wrap: wrap; gap: 8px; }
.chip { padding: 5px 12px; border-radius: 99px; border: 1px solid var(--line); background: var(--bg); font-size: 15px; font-weight: 600; }
.spin { width: 34px; height: 34px; border-radius: 50%; border: 4px solid var(--line); border-top-color: var(--accent); animation: spin 1s linear infinite; margin: 8px 0 14px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spin { animation: none; border-top-color: var(--line); border-right-color: var(--accent); } }
h2 { margin: 0 0 6px; font-size: 22px; line-height: 1.25; }
.big { margin: 0 0 12px; color: var(--soft); }
.pick { display: block; width: 100%; text-align: start; margin: 8px 0; padding: 12px 14px; font: inherit; color: var(--ink); background: var(--bg); border: 2px solid var(--line); border-radius: 12px; cursor: pointer; }
.pick:hover { border-color: var(--accent); }
textarea { width: 100%; min-height: 110px; font: inherit; color: var(--ink); background: var(--bg); border: 2px solid var(--line); border-radius: 12px; padding: 10px 12px; }
.go { margin-top: 10px; padding: 12px 18px; font: inherit; font-weight: 700; color: var(--accent-ink); background: var(--accent); border: 0; border-radius: 12px; cursor: pointer; }
`;

export interface OverlayHandlers {
  onPick(c: Candidate): void;
  onPaste(text: string): void;
  onClose(): void;
}

type Props = Record<string, unknown> & { class?: string };
const h = (tag: string, props: Props = {}, ...kids: (Node | string | false | undefined)[]): HTMLElement => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  kids.forEach((c) => c && n.append(c));
  return n;
};

const icon = (key: string): HTMLElement => {
  const span = h('span', { class: 'icon', 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ICONS[key] ?? ICONS.use}"/></svg>`;
  return span;
};

export interface OverlayOptions {
  /** Render inside this element as part of the page, instead of floating over it (used by the website). */
  mount?: HTMLElement;
  /** Open shadow root, for tests and the design preview. The extension uses a closed one. */
  open?: boolean;
  /** The visitor's language ("de", "pt-BR", ...). Unsupported languages get English. */
  language?: string;
}

export class Overlay {
  private readonly host = document.createElement('div');
  private readonly root: ShadowRoot;
  private readonly card: HTMLElement;
  private dir: 'ltr' | 'rtl' = 'ltr';
  private lastChoices: string[] = [];
  private lastCandidate?: Candidate;
  private sentText?: string;
  private copy: Copy;

  constructor(
    private readonly handlers: OverlayHandlers,
    opts: OverlayOptions = {},
  ) {
    this.copy = copyFor(opts.language ?? navigator.language);
    this.root = this.host.attachShadow({ mode: opts.open ? 'open' : 'closed' });
    this.root.append(h('style', {}, CSS));
    this.card = h('section', { class: 'card', role: 'dialog', 'aria-label': this.copy.name, 'aria-live': 'polite', tabindex: '-1' });
    this.root.append(this.card);
    this.card.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') this.handlers.onClose();
    });
    if (opts.mount) {
      this.card.classList.add('inline');
      opts.mount.append(this.host);
    } else {
      document.documentElement.append(this.host);
    }
  }

  get shadow(): ShadowRoot {
    return this.root;
  }

  close() {
    this.host.remove();
  }

  private frame(...body: (Node | false | undefined)[]) {
    const x = h('button', { class: 'x', 'aria-label': this.copy.close, title: this.copy.close, onclick: () => this.handlers.onClose() }, '×');
    this.card.setAttribute('dir', this.dir);
    this.card.replaceChildren(h('header', {}, h('span', { class: 'brand' }, this.copy.name), x), h('div', { class: 'scroll' }, ...body));
    this.card.focus({ preventScroll: true }); // keeps Escape working without drawing a ring on the close button
  }

  showPicker(cands: Candidate[]) {
    this.frame(
      h('h2', {}, this.copy.pickTitle),
      ...cands.map((c) => h('button', { class: 'pick', onclick: () => this.handlers.onPick(c) }, c.label.length > 110 ? `${c.label.slice(0, 110)}…` : c.label)),
    );
  }

  showPaste() {
    const ta = h('textarea', { 'aria-label': this.copy.pasteHelp }) as HTMLTextAreaElement;
    this.frame(
      h('h2', {}, this.copy.pasteTitle),
      h('p', { class: 'big' }, this.copy.pasteHelp),
      ta,
      h('button', { class: 'go', onclick: () => ta.value.trim() && this.handlers.onPaste(ta.value) }, this.copy.pasteButton),
    );
    ta.focus();
  }

  showSending(c: Candidate) {
    this.lastCandidate = c;
    this.lastChoices = c.choices;
    this.showLoading(this.copy.loadingBox, c.choices);
  }

  /** Loading state for a pasted address: no message text was captured, so there is no choice list. */
  showChecking(sentNote: string) {
    this.lastCandidate = undefined;
    this.lastChoices = [];
    this.sentText = sentNote;
    this.showLoading(this.copy.loadingPages, []);
  }

  private showLoading(step: string, choices: string[]) {
    const c = this.lastCandidate;
    this.frame(
      h('h2', {}, this.copy.loadingTitle),
      h('div', { class: 'spin', role: 'status', 'aria-label': step }),
      h('p', { class: 'big' }, step),
      choices.length > 0 && h('div', {}, h('b', {}, this.copy.yourOptions), h('div', { class: 'options' }, ...choices.slice(0, 6).map((o) => h('span', { class: 'chip' }, o)))),
      h('p', { class: 'meta' }, this.copy.loadingSlow),
      c ? this.sentNote(c.choices.length, c.policyLinks.length) : this.sentText ? h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', { class: 'meta' }, this.sentText)) : undefined,
    );
  }

  private sentNote(choices: number, links: number) {
    return h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', { class: 'meta' }, this.copy.sent(choices, links)));
  }

  showError() {
    this.frame(h('h2', {}, this.copy.errorTitle), h('p', { class: 'big' }, this.copy.errorBody));
  }

  /** Called for each event from the backend. */
  update(ev: ExplainEvent, language?: string) {
    if (language) {
      this.copy = copyFor(language);
      this.dir = RTL.has(language.split('-')[0]) ? 'rtl' : 'ltr';
    }
    if (ev.type === 'provisional') this.showLoading(this.copy.loadingPages, this.lastChoices);
    else if (ev.type === 'completed') this.showExplanation(ev.explanation);
    else if (ev.type === 'failed') this.showError();
  }

  private row(f: Finding): HTMLElement {
    const status = f.status === 'stated' ? 'stated' : f.status === 'unclear' ? 'unclear' : 'missing';
    const answer = f.status === 'not-addressed' ? this.copy.theyDontSay : f.answer || this.copy.notFound;
    const quotes = f.citations.length
      ? h('details', {}, h('summary', {}, this.copy.whereItSays), ...f.citations.map((c) => h('blockquote', {}, `“${c.quote}”`)))
      : undefined;
    return h(
      'section',
      { class: 'row', 'data-status': status },
      icon(f.question),
      h('div', {}, h('h3', {}, this.copy.questions[f.question as keyof Copy['questions']] ?? f.question, status === 'unclear' && h('span', { class: 'pill' }, this.copy.notClear)), h('p', { class: status === 'missing' ? 'missing' : '' }, answer), quotes),
    );
  }

  private showExplanation(x: Explanation) {
    const read = x.sources.filter((s) => s.kind === 'policy');
    const readLine = read.length === 0 ? this.copy.readOnlyMessage : this.copy.readMessageAnd(read.length);
    const links = read.flatMap((s, i) => {
      let name = s.url;
      try {
        name = new URL(s.url).pathname.replace(/\/$/, '').split('/').pop() || new URL(s.url).hostname;
      } catch {
        /* keep the raw address */
      }
      const a = h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, name);
      return i ? [', ', a] : [a];
    });
    this.frame(
      h('div', { class: 'short' }, h('b', {}, this.copy.inShort), h('p', {}, x.summary)),
      ...x.findings.map((f) => this.row(f)),
      x.openQuestions.length > 0 && h('div', { class: 'notsaid' }, h('b', {}, this.copy.notSaid), h('ul', {}, ...x.openQuestions.map((q) => h('li', {}, q)))),
      h(
        'div',
        { class: 'meta' },
        readLine,
        links.length > 0 && h('span', {}, ' (', ...links, ')'),
        x.sources.some((s) => s.excerpted) && h('div', {}, this.copy.readLong),
        x.unreadLinks.length > 0 && h('div', {}, `${this.copy.couldNotRead} ${x.unreadLinks.map((u) => u.url).join(', ')}`),
        this.lastCandidate ? this.sentNote(this.lastCandidate.choices.length, this.lastCandidate.policyLinks.length) : this.sentText ? h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', { class: 'meta' }, this.sentText)) : undefined,
      ),
      h('div', { class: 'foot' }, this.copy.footer),
    );
  }
}
