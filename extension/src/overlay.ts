import type { Candidate } from './detect.ts';
import { copyFor, type Copy } from './copy.ts';
import type { ExplainEvent, Explanation, Finding, QuestionId } from '../../backend/src/core/types.ts';
import type { Points, Score } from '../../backend/src/core/score.ts';

// The overlay lives in a shadow root so the page's CSS cannot restyle it and ours cannot leak out. The website mounts
// it inline (each part a card on the page's ground); the extension floats it as one panel over any page.
// Sizes are in em from one base size, so the website's text size control (--aj-scale) scales all of it.

const RTL = new Set(['ar', 'he', 'fa', 'ur']);
const ORDER: QuestionId[] = ['collected', 'use', 'shared', 'retention', 'choices'];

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
  --card: #ffffff; --ink: #1d2130; --soft: #545b6e; --line: #ebe3d3; --wash: #faf5ea;
  --accent: #2b4ce0; --accent-ink: #ffffff; --accent-wash: #edf0fd;
  --teal: #0f6b5d; --tag: #f6dd96; --tag-ink: #4d3800;
  --night: #1f2029; --night-ink: #f3efe6; --night-soft: #c9c4b8; --gold: #f2c14e;
  --open: #fdf3dc; --open-line: #efd08a; --open-ink: #5c4100;
  --b-be-careful: #a6321a; --t-be-careful: #9a2e17;
  --b-not-great: #d06a22; --t-not-great: #a6431a;
  --b-mixed: #e2b63a; --t-mixed: #765700;
  --b-fairly-good: #45a193; --t-fairly-good: #1d6b60;
  --b-very-good: #0f6b5d; --t-very-good: #0f6b5d;
  --band: var(--teal); --band-ink: var(--teal);
  container-type: inline-size;
  font-family: "AskJuni Atkinson", "Atkinson Hyperlegible Next", "Atkinson Hyperlegible", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Hiragino Sans", "Noto Sans JP", "Noto Sans SC", "Noto Sans Devanagari", sans-serif;
  font-size: calc(16px * var(--aj-scale, 1)); line-height: 1.5; color: var(--ink);
  -webkit-font-smoothing: antialiased; caret-color: var(--accent);
}
@media (prefers-color-scheme: dark) {
  .card {
    --card: #1c1e27; --ink: #f3efe6; --soft: #b8b3a7; --line: #343641; --wash: #23252f;
    --accent: #93a6ff; --accent-ink: #0f1230; --accent-wash: #262b45;
    --teal: #5cc4b2; --tag: #4a3a12; --tag-ink: #f5d98c;
    --night: #2a2c37; --night-ink: #f3efe6; --night-soft: #c9c4b8; --gold: #f2c14e;
    --open: #2e2615; --open-line: #6b5420; --open-ink: #f5d98c;
    --b-be-careful: #e0633f; --t-be-careful: #f08a6c; --b-not-great: #ee8a3a; --t-not-great: #f4a466;
    --b-mixed: #ebc655; --t-mixed: #f0d27a; --b-fairly-good: #5cc4b2; --t-fairly-good: #7fd4c5;
    --b-very-good: #3fb39a; --t-very-good: #6fd0ba;
  }
}
.card ::selection { background: var(--accent); color: var(--accent-ink); }
.card[data-band="be-careful"] { --band: var(--b-be-careful); --band-ink: var(--t-be-careful); }
.card[data-band="not-great"] { --band: var(--b-not-great); --band-ink: var(--t-not-great); }
.card[data-band="mixed"] { --band: var(--b-mixed); --band-ink: var(--t-mixed); }
.card[data-band="fairly-good"] { --band: var(--b-fairly-good); --band-ink: var(--t-fairly-good); }
.card[data-band="very-good"] { --band: var(--b-very-good); --band-ink: var(--t-very-good); }

/* Floating panel (extension) */
.card.float {
  position: fixed; z-index: 2147483647; inset-inline-end: 1.25em; bottom: 1.25em;
  width: min(27.5em, calc(100vw - 24px)); max-height: min(86vh, 48em);
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--card); border-radius: 1.25em; border: 1px solid var(--line);
  box-shadow: 0 1.1em 3em rgba(29, 33, 48, .24), 0 .15em .4em rgba(29, 33, 48, .10);
}
.card.float:focus { outline: none; }
.bar { display: flex; align-items: center; justify-content: space-between; padding: .7em .7em .2em 1.25em; }
.brand { font-weight: 800; font-size: 1em; letter-spacing: -.01em; }
.x { inline-size: 2.5em; block-size: 2.5em; border: 0; border-radius: .7em; background: transparent; color: var(--soft); cursor: pointer; display: grid; place-items: center; }
.x svg { inline-size: 1.15em; block-size: 1.15em; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; fill: none; }
.x:hover { background: var(--wash); color: var(--ink); }
.scroll { overflow: auto; padding: 0 1.25em 1.25em; scrollbar-color: var(--line) transparent; scrollbar-width: thin; }
.float .block + .block { border-top: 1px solid var(--line); }
.float .block { padding: 1.1em 0; }
.float .block.limits { padding: 1.1em 1.15em; margin-top: .4em; border: 0; }

/* Inline (website): each part is its own card on the page's ground */
.card.inline .scroll { padding: 0; overflow: visible; display: grid; gap: 1.25em; }
.card.inline .block { background: var(--card); border-radius: 1.25em; padding: 1.5em 1.6em; box-shadow: 0 .1em .25em rgba(29, 33, 48, .05), 0 .6em 1.8em rgba(29, 33, 48, .06); }
.card.inline .block.plain { background: transparent; box-shadow: none; padding: 0 .2em; }

h2, h3, h4, p { margin: 0; }
button { font: inherit; }
a { color: var(--accent); text-underline-offset: .18em; text-decoration-thickness: .08em; }
button:focus-visible, summary:focus-visible, textarea:focus-visible, a:focus-visible { outline: .19em solid var(--accent); outline-offset: .15em; border-radius: .4em; }

/* Score card */
.head { display: flex; align-items: center; justify-content: space-between; gap: .75em; flex-wrap: wrap; margin-bottom: 1.1em; }
.site { font-size: 1.4em; font-weight: 800; letter-spacing: -.015em; overflow-wrap: anywhere; }
.tag { font-size: .72em; font-weight: 700; letter-spacing: .02em; padding: .35em .8em; border-radius: 99em; background: var(--tag); color: var(--tag-ink); white-space: nowrap; }
.meter { display: grid; grid-template-columns: auto 1fr; gap: 1.6em; align-items: center; }
.strip { display: flex; gap: .85em; padding: .2em 0; }
.pair { display: grid; justify-items: center; gap: .45em; padding: .35em .3em .3em; border: 0; border-radius: .7em; background: transparent; color: var(--soft); cursor: pointer; }
.pair:hover, .pair:focus-visible { background: var(--wash); color: var(--ink); }
.slots { display: flex; gap: .3em; }
.slot { position: relative; display: block; inline-size: 1.3em; block-size: 3.6em; border-radius: .5em; border: .14em solid color-mix(in srgb, var(--band) 55%, transparent); }
.slot.on { border-color: var(--band); }
.slot.on::before { content: ""; position: absolute; inset: -1px; border-radius: inherit; background: var(--band);
  animation: fill .7s cubic-bezier(.16, 1, .3, 1) backwards; animation-delay: calc(var(--i) * 55ms + 120ms); }
.slot.na { border: .14em dashed color-mix(in srgb, var(--soft) 60%, transparent);
  background: repeating-linear-gradient(135deg, transparent 0 .3em, color-mix(in srgb, var(--soft) 22%, transparent) .3em .45em); }
@keyframes fill { from { clip-path: inset(100% 0 0 0); } to { clip-path: inset(0 0 0 0); } }
.glyph { inline-size: 1.2em; block-size: 1.2em; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.loading .slot { border-color: var(--line); animation: wait 1.6s ease-in-out infinite; animation-delay: calc(var(--i) * 90ms); }
@keyframes wait { 0%, 100% { background: transparent; } 50% { background: var(--wash); } }
.score { font-size: 1.15em; font-weight: 700; display: flex; align-items: baseline; gap: .3em; flex-wrap: wrap; font-variant-numeric: tabular-nums; }
.score .n { font-size: 3.2em; line-height: .95; font-weight: 800; letter-spacing: -.03em; }
.band { margin-top: .15em; font-size: 1.6em; font-weight: 800; letter-spacing: -.01em; color: var(--band-ink); }
.sum { margin-top: .55em; font-size: 1.05em; line-height: 1.45; max-width: 34ch; }
.none { font-size: 1.2em; font-weight: 700; }
.note { margin-top: 1.1em; font-size: .88em; color: var(--soft); }
.capnote { margin-top: 1em; padding: .7em .9em; border-radius: .8em; background: color-mix(in srgb, var(--b-be-careful) 10%, var(--card)); color: var(--ink); font-size: .92em; font-weight: 600; }

/* How we got it */
.how h3 { font-size: 1.35em; font-weight: 800; letter-spacing: -.015em; }
.rule { margin-top: .2em; color: var(--soft); font-size: .95em; }
.rows { margin-top: .8em; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; column-gap: 1.1em; }
.row { grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: center; padding: .95em 0; border-top: 1px solid var(--line); transition: background-color .25s ease-out, box-shadow .25s ease-out; }
.row:first-child { border-top-color: transparent; }
.row.lit { background: var(--accent-wash); box-shadow: -.6em 0 0 var(--accent-wash), .6em 0 0 var(--accent-wash); }
.row h4 { font-size: 1.02em; font-weight: 800; }
.row p { color: var(--soft); margin-top: .1em; }
.row .said-not { color: var(--open-ink); font-weight: 700; }
.pts { display: flex; align-items: center; gap: .55em; white-space: nowrap; }
.dots { display: flex; gap: .3em; }
.dot { inline-size: .95em; block-size: .95em; border-radius: 50%; border: .14em solid var(--teal); }
.dot.on { background: var(--teal); }
.dot.na { border-style: dashed; border-color: var(--soft); }
.word { font-weight: 700; font-size: .95em; min-inline-size: 5.5em; }
.pill { font-size: .8em; font-weight: 700; padding: .15em .65em; border-radius: 99em; background: var(--open); color: var(--open-ink); border: 1px solid var(--open-line); }
.where { padding: .5em 1em; border-radius: 99em; border: .12em solid var(--accent); background: transparent; color: var(--accent); font-weight: 700; font-size: .85em; cursor: pointer; white-space: nowrap; }
.where:hover, .where[aria-expanded="true"] { background: var(--accent); color: var(--accent-ink); }
.quotes { grid-column: 1 / -1; margin-top: .7em; display: grid; gap: .5em; }
.quotes[hidden] { display: none; }
blockquote { margin: 0; padding: .7em .9em; background: var(--wash); border-radius: .7em; color: var(--ink); font-size: .92em; line-height: 1.5; }
@container (max-width: 36em) {
  .meter { grid-template-columns: 1fr; gap: 1em; }
  .strip { justify-content: space-between; gap: .2em; }
  .rows { grid-template-columns: minmax(0, 1fr) auto; }
  .row { row-gap: .55em; }
  .row .text { grid-column: 1 / -1; }
}

/* Things they do not tell you */
.open h3 { font-size: 1.1em; font-weight: 800; color: var(--open-ink); }
.card.inline .block.open, .float .block.open { background: var(--open); }
.float .block.open { padding: 1em 1.1em; border-radius: 1em; border: 0; margin-top: .4em; }
.open ul { margin: .5em 0 0; padding-inline-start: 1.2em; }
.open li { margin: .3em 0; }

/* What was read */
.meta { font-size: .9em; color: var(--soft); display: grid; gap: .4em; }
details summary { cursor: pointer; color: var(--accent); font-weight: 700; padding: .2em 0; }
details p { margin-top: .3em; }

/* What the score can and cannot tell you */
.card.inline .block.limits, .block.limits { background: var(--night); color: var(--night-ink); border-radius: 1.25em; }
.limits h3 { color: var(--gold); font-size: 1.1em; font-weight: 800; }
.limits p { margin-top: .35em; color: var(--night-ink); }
.limits summary { color: var(--night-ink); text-decoration: underline; text-underline-offset: .2em; margin-top: .5em; }
.limits summary:focus-visible { outline-color: var(--gold); }
.rules { margin: .8em 0 0; display: grid; gap: .9em; }
.rules dt { font-weight: 800; color: var(--gold); }
.rules dd { margin: .25em 0 0; display: grid; gap: .2em; color: var(--night-soft); }
.rules dd span { display: flex; gap: .55em; align-items: baseline; }
.rules b { color: var(--night-ink); font-variant-numeric: tabular-nums; min-inline-size: 1.1em; }
.rules .extra { color: var(--night-soft); margin-top: .2em; }
.ver { margin-top: .9em; font-size: .85em; color: var(--night-soft); }
.foot { font-size: .9em; color: var(--soft); }

/* Loading, picking, pasting, errors */
h2.title { font-size: 1.4em; font-weight: 800; letter-spacing: -.015em; margin-bottom: .5em; }
.step { font-weight: 700; margin-top: .9em; }
.big { color: var(--soft); margin-bottom: .8em; }
.options { margin: .5em 0 0; display: flex; flex-wrap: wrap; gap: .45em; }
.chip { padding: .3em .8em; border-radius: 99em; border: 1px solid var(--line); background: var(--card); font-size: .92em; font-weight: 700; }
.slow { margin-top: .8em; font-size: .9em; color: var(--soft); }
.pick { display: block; width: 100%; text-align: start; margin: .5em 0; padding: .8em 1em; color: var(--ink); background: var(--card); border: .12em solid var(--line); border-radius: .9em; cursor: pointer; }
.pick:hover { border-color: var(--accent); }
textarea { width: 100%; min-height: 7em; font: inherit; color: var(--ink); background: var(--card); border: .12em solid var(--line); border-radius: .9em; padding: .7em .8em; }
.go { margin-top: .7em; padding: .75em 1.2em; font-weight: 700; color: var(--accent-ink); background: var(--accent); border: 0; border-radius: .9em; cursor: pointer; }
@media (prefers-reduced-motion: reduce) {
  .slot.on::before, .loading .slot { animation: none; }
  .row { transition: none; }
}
`;

export interface OverlayHandlers {
  onPick(c: Candidate): void;
  onPaste(text: string): void;
  onClose(): void;
}

type Props = Record<string, unknown> & { class?: string };
const h = (tag: string, props: Props = {}, ...kids: (Node | string | false | undefined | null)[]): HTMLElement => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') n.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') (n as unknown as Record<string, unknown>)[k] = v;
    else n.setAttribute(k, String(v));
  }
  kids.forEach((c) => c && n.append(c));
  return n;
};

const svg = (path: string, cls: string): SVGElement => {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', cls);
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  s.append(p);
  return s;
};

const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (m, k) => values[k] ?? m);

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
  private readonly inline: boolean;
  private dir: 'ltr' | 'rtl' = 'ltr';
  private language: string;
  private lastChoices: string[] = [];
  private lastCandidate?: Candidate;
  private sentText?: string;
  private copy: Copy;

  constructor(
    private readonly handlers: OverlayHandlers,
    opts: OverlayOptions = {},
  ) {
    this.language = opts.language ?? navigator.language;
    this.copy = copyFor(this.language);
    this.inline = !!opts.mount;
    this.root = this.host.attachShadow({ mode: opts.open ? 'open' : 'closed' });
    this.root.append(h('style', {}, CSS));
    this.card = h('section', { class: `card ${this.inline ? 'inline' : 'float'}`, role: this.inline ? 'region' : 'dialog', 'aria-label': this.copy.name, 'aria-live': 'polite', tabindex: '-1' });
    this.root.append(this.card);
    this.card.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape' && !this.inline) this.handlers.onClose();
    });
    (opts.mount ?? document.documentElement).append(this.host);
  }

  get shadow(): ShadowRoot {
    return this.root;
  }

  close() {
    this.host.remove();
  }

  private frame(...body: (Node | false | undefined | null)[]) {
    this.card.setAttribute('dir', this.dir);
    this.card.removeAttribute('data-band');
    const scroll = h('div', { class: 'scroll' }, ...body);
    if (this.inline) {
      this.card.replaceChildren(scroll);
    } else {
      const x = h('button', { class: 'x', 'aria-label': this.copy.close, title: this.copy.close, onclick: () => this.handlers.onClose() });
      x.append(svg('M6 6l12 12M18 6L6 18', ''));
      this.card.replaceChildren(h('div', { class: 'bar' }, h('span', { class: 'brand' }, this.copy.name), x), scroll);
      this.card.focus({ preventScroll: true }); // keeps Escape working without drawing a ring on the close button
    }
  }

  showPicker(cands: Candidate[]) {
    this.frame(
      h('div', { class: 'block plain' },
        h('h2', { class: 'title' }, this.copy.pickTitle),
        ...cands.map((c) => h('button', { class: 'pick', onclick: () => this.handlers.onPick(c) }, c.label.length > 110 ? `${c.label.slice(0, 110)}…` : c.label)),
      ),
    );
  }

  showPaste() {
    const ta = h('textarea', { 'aria-label': this.copy.pasteHelp }) as HTMLTextAreaElement;
    this.frame(
      h('div', { class: 'block plain' },
        h('h2', { class: 'title' }, this.copy.pasteTitle),
        h('p', { class: 'big' }, this.copy.pasteHelp),
        ta,
        h('button', { class: 'go', onclick: () => ta.value.trim() && this.handlers.onPaste(ta.value) }, this.copy.pasteButton),
      ),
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
      h('div', { class: 'block loading' },
        h('h2', { class: 'title' }, this.copy.loadingTitle),
        this.strip(undefined),
        h('p', { class: 'step', role: 'status' }, step),
        choices.length > 0 && h('div', { class: 'step' }, this.copy.yourOptions, h('div', { class: 'options' }, ...choices.slice(0, 6).map((o) => h('span', { class: 'chip' }, o)))),
        h('p', { class: 'slow' }, this.copy.loadingSlow),
        h('div', { class: 'meta' }, c ? this.sentNote(c.choices.length, c.policyLinks.length) : this.sentText ? h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', {}, this.sentText)) : undefined),
      ),
    );
  }

  private sentNote(choices: number, links: number) {
    return h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', {}, this.copy.sent(choices, links)));
  }

  showError() {
    this.frame(h('div', { class: 'block plain' }, h('h2', { class: 'title' }, this.copy.errorTitle), h('p', { class: 'big' }, this.copy.errorBody)));
  }

  /** Called for each event from the backend. */
  update(ev: ExplainEvent, language?: string) {
    if (language) {
      this.language = language;
      this.copy = copyFor(language);
      this.dir = RTL.has(language.split('-')[0]) ? 'rtl' : 'ltr';
    }
    if (ev.type === 'provisional') this.showLoading(this.copy.loadingPages, this.lastChoices);
    else if (ev.type === 'completed') this.showExplanation(ev.explanation);
    else if (ev.type === 'failed') this.showError();
  }

  private number(value: number) {
    try {
      return new Intl.NumberFormat(this.language, { maximumFractionDigits: 1 }).format(value);
    } catch {
      return String(value);
    }
  }

  private pointWord(p: Points | null | undefined) {
    return p === null || p === undefined ? this.copy.notChecked : this.copy.pointWords[p];
  }

  /** Ten slots in five pairs, one pair per question, in the same order as the rows below. */
  private strip(score: Score | undefined, rows?: Map<QuestionId, HTMLElement>) {
    let i = 0;
    const pairs = ORDER.map((q) => {
      const p = score ? score.points[q] : undefined;
      const slots = [0, 1].map((k) => h('i', { class: `slot${p === null ? ' na' : p !== undefined && k < p ? ' on' : ''}`, style: `--i:${i++}` }));
      const title = this.copy.questions[q];
      const label = score ? `${title}: ${fill(this.copy.pointsAria, { word: this.pointWord(p), n: String(p ?? 0) })}` : title;
      const row = rows?.get(q);
      const pair = h('button', {
        class: 'pair', type: 'button', 'aria-label': label, title: label, tabindex: score ? undefined : '-1',
        onmouseenter: () => row?.classList.add('lit'), onmouseleave: () => row?.classList.remove('lit'),
        onfocus: () => row?.classList.add('lit'), onblur: () => row?.classList.remove('lit'),
        onclick: () => this.openRow(row),
      }, h('span', { class: 'slots' }, ...slots));
      pair.append(svg(ICONS[q], 'glyph'));
      return pair;
    });
    const label = score?.value != null ? fill(this.copy.outOf, { n: this.number(score.value) }) : this.copy.loadingTitle;
    return h('div', { class: 'strip', role: 'group', 'aria-label': label }, ...pairs);
  }

  private openRow(row: HTMLElement | undefined) {
    if (!row) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    row.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
    const where = row.querySelector<HTMLButtonElement>('.where');
    if (where && where.getAttribute('aria-expanded') !== 'true') where.click();
    (where ?? row).focus({ preventScroll: true });
  }

  private row(f: Finding, score: Score | undefined): HTMLElement {
    const notSaid = f.status === 'not-addressed';
    const answer = notSaid ? this.copy.theyDontSay : f.answer || this.copy.notFound;
    const id = `q-${f.question}`;
    const quotes = f.citations.length ? h('div', { class: 'quotes', id: `${id}-quotes`, hidden: '' }, ...f.citations.map((c) => h('blockquote', {}, `“${c.quote}”`))) : undefined;
    const where = quotes
      ? h('button', {
          class: 'where', type: 'button', 'aria-expanded': 'false', 'aria-controls': `${id}-quotes`,
          onclick: (e: Event) => {
            const b = e.currentTarget as HTMLElement;
            const open = b.getAttribute('aria-expanded') !== 'true';
            b.setAttribute('aria-expanded', String(open));
            quotes.hidden = !open;
          },
        }, this.copy.whereItSays)
      : h('span', {});
    let pts: HTMLElement;
    if (score) {
      const p = score.points[f.question];
      const label = p === null ? this.copy.notChecked : fill(this.copy.pointsAria, { word: this.pointWord(p), n: String(p) });
      pts = h('div', { class: 'pts', role: 'img', 'aria-label': label },
        h('span', { class: 'dots', 'aria-hidden': 'true' }, ...[0, 1].map((k) => h('i', { class: `dot${p === null ? ' na' : k < (p ?? 0) ? ' on' : ''}` }))),
        h('span', { class: 'word', 'aria-hidden': 'true' }, this.pointWord(p)),
      );
    } else {
      pts = h('div', { class: 'pts' }, f.status === 'unclear' ? h('span', { class: 'pill' }, this.copy.notClear) : h('span', {}));
    }
    return h('article', { class: 'row', id },
      h('div', { class: 'text' }, h('h4', {}, this.copy.questions[f.question as keyof Copy['questions']] ?? f.question), h('p', { class: notSaid ? 'said-not' : '' }, answer)),
      pts, where, quotes);
  }

  private siteName(x: Explanation) {
    const notice = x.sources.find((s) => s.kind === 'notice');
    try {
      return new URL(notice?.url ?? '').hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  private showExplanation(x: Explanation) {
    const score = x.score;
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
    const findings = ORDER.map((q) => x.findings.find((f) => f.question === q)).filter((f): f is Finding => !!f);
    const rowEls = new Map(findings.map((f) => [f.question, this.row(f, score)] as const));
    const site = this.siteName(x);
    const excerpted = x.sources.some((s) => s.excerpted);

    let scoreBlock: HTMLElement;
    if (score) {
      const value = score.value;
      const [before, after] = this.copy.outOf.split('{n}');
      scoreBlock = h('section', { class: 'block scorecard' },
        h('div', { class: 'head' }, site && h('h2', { class: 'site' }, site), h('span', { class: 'tag' }, fill(this.copy.rulesTag, { v: score.rules }))),
        h('div', { class: 'meter' },
          this.strip(score, rowEls),
          h('div', { class: 'words' },
            value != null
              ? h('p', { class: 'score' }, before && h('span', {}, before.trim()), h('span', { class: 'n' }, this.number(value)), after && h('span', {}, after.trim()))
              : h('p', { class: 'none' }, this.copy.notEnough),
            value != null && score.band ? h('p', { class: 'band' }, this.copy.bands[score.band]) : h('p', { class: 'note' }, fill(this.copy.checkedOf, { n: String(score.checked) })),
            h('p', { class: 'sum' }, x.summary),
          ),
        ),
        score.cap && value != null && h('p', { class: 'capnote' }, this.copy.capped),
        score.coverage === 'partial' && h('p', { class: 'note' }, fill(this.copy.partial, { n: String(score.checked) })),
        excerpted && h('p', { class: 'note' }, this.copy.readLong),
      );
    } else {
      scoreBlock = h('section', { class: 'block scorecard' }, site && h('div', { class: 'head' }, h('h2', { class: 'site' }, site)), h('p', { class: 'sum' }, x.summary), excerpted && h('p', { class: 'note' }, this.copy.readLong));
    }

    const heading = score?.value != null ? fill(this.copy.howWeGot, { n: this.number(score.value) }) : this.copy.howWeChecked;
    const how = h('section', { class: 'block how' }, h('h3', {}, heading), score && h('p', { class: 'rule' }, this.copy.pointsRule), h('div', { class: 'rows' }, ...rowEls.values()));

    const open = x.openQuestions.length > 0 && h('section', { class: 'block open' }, h('h3', {}, this.copy.notSaid), h('ul', {}, ...x.openQuestions.map((q) => h('li', {}, q))));

    const meta = h('section', { class: 'block plain meta' },
      h('p', {}, !this.lastCandidate && this.sentText && read.length > 0 ? this.copy.readPages(read.length) : readLine, links.length > 0 && h('span', {}, ' (', ...links, ')')),
      x.unreadLinks.length > 0 && h('p', {}, `${this.copy.couldNotRead} ${x.unreadLinks.map((u) => u.url).join(', ')}`),
      this.lastCandidate ? this.sentNote(this.lastCandidate.choices.length, this.lastCandidate.policyLinks.length) : this.sentText ? h('details', {}, h('summary', {}, this.copy.sentTitle), h('p', {}, this.sentText)) : undefined,
    );

    const limits = score && h('section', { class: 'block limits' },
      h('h3', {}, this.copy.limitsTitle),
      h('p', {}, this.copy.limitsBody),
      h('details', {},
        h('summary', {}, this.copy.seeRules),
        h('dl', { class: 'rules' }, ...ORDER.flatMap((q) => [
          h('dt', {}, this.copy.questions[q]),
          h('dd', {}, ...[2, 1, 0].map((p) => h('span', {}, h('b', {}, String(p)), this.copy.rules[q][2 - p]))),
        ])),
        h('p', { class: 'extra' }, this.copy.rulesNotChecked),
        h('p', { class: 'extra' }, this.copy.rulesCap),
        h('p', { class: 'ver' }, fill(this.copy.rulesTag, { v: score.rules })),
      ),
    );

    const foot = h('p', { class: 'block plain foot' }, this.copy.footer);
    this.frame(scoreBlock, how, open, meta, limits, foot);
    if (score?.band) this.card.dataset.band = score.band; // frame() clears it
  }
}
