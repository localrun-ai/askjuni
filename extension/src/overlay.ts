import type { Candidate } from './detect.ts';
import type { ExplainEvent, Explanation } from '../../backend/src/core/types.ts';

// The overlay lives in a shadow root so the page's CSS cannot restyle it and ours cannot leak out.

const RTL = new Set(['ar', 'he', 'fa', 'ur']);

const CSS = `
:host { all: initial; }
.box { position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; width: min(420px, calc(100vw - 32px)); max-height: 80vh; overflow: auto;
  background: #fff; color: #111; border: 2px solid #1f3fbf; border-radius: 10px; box-shadow: 0 8px 30px rgba(0,0,0,.3);
  font: 15px/1.5 system-ui, sans-serif; padding: 14px 16px; box-sizing: border-box; }
h2 { font-size: 15px; margin: 0 0 8px; display: flex; justify-content: space-between; align-items: center; }
button { font: inherit; cursor: pointer; }
.x { border: 0; background: none; font-size: 20px; line-height: 1; }
.tag { display: inline-block; font-size: 12px; font-weight: 700; padding: 1px 8px; border: 1px solid #1f3fbf; color: #1f3fbf; border-radius: 99px; margin-bottom: 8px; }
.q { font-weight: 700; text-transform: capitalize; }
.status { font-size: 12px; margin-left: 6px; color: #555; }
blockquote { margin: 4px 0 8px; padding-left: 10px; border-inline-start: 3px solid #bbb; color: #333; font-size: 13px; }
ul { padding-inline-start: 20px; margin: 4px 0; }
.note { font-size: 12px; color: #555; margin-top: 8px; }
.pick { display: block; width: 100%; text-align: start; margin: 6px 0; padding: 8px; border: 1px solid #1f3fbf; background: #fff; border-radius: 6px; }
textarea { width: 100%; min-height: 90px; box-sizing: border-box; font: inherit; }
.go { margin-top: 6px; padding: 6px 12px; border: 0; background: #1f3fbf; color: #fff; border-radius: 6px; }
`;

export interface OverlayHandlers {
  onPick(c: Candidate): void;
  onPaste(text: string): void;
  onClose(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]) => {
  const n = document.createElement(tag);
  Object.assign(n, props);
  if (props.class) n.className = props.class;
  kids.forEach((k) => n.append(k));
  return n;
};

export class Overlay {
  private readonly host = document.createElement('div');
  private readonly box: HTMLElement;
  private dir: 'ltr' | 'rtl' = 'ltr';

  constructor(private readonly h: OverlayHandlers) {
    const root = this.host.attachShadow({ mode: 'closed' });
    root.append(el('style', { textContent: CSS }));
    this.box = el('div', { class: 'box' });
    this.box.setAttribute('role', 'dialog');
    this.box.setAttribute('aria-label', 'AskJuni explanation');
    root.append(this.box);
    document.documentElement.append(this.host);
  }

  close() {
    this.host.remove();
  }

  private frame(...body: Node[]) {
    const close = el('button', { class: 'x', textContent: '×' });
    close.setAttribute('aria-label', 'Close');
    close.onclick = () => this.h.onClose();
    this.box.dir = this.dir;
    this.box.replaceChildren(el('h2', {}, 'AskJuni', close), ...body);
  }

  showPicker(cands: Candidate[]) {
    this.frame(el('p', {}, 'More than one prompt is visible. Which one?'), ...cands.map((c) => { const b = el('button', { class: 'pick', textContent: c.label }); b.onclick = () => this.h.onPick(c); return b; }));
  }

  showPaste(reason: string) {
    const ta = el('textarea');
    const go = el('button', { class: 'go', textContent: 'Explain this text' });
    go.onclick = () => ta.value.trim() && this.h.onPaste(ta.value);
    this.frame(el('p', {}, reason), ta, go);
  }

  showSending(c: Candidate) {
    this.frame(
      el('p', {}, 'Reading…'),
      el('p', { class: 'note' }, `Sent to AskJuni: the notice text, ${c.choices.length} choice label(s) and ${c.policyLinks.length} policy link(s). Not sent: anything you typed, account details or the rest of the page.`),
    );
  }

  showError(message: string) {
    this.frame(el('p', {}, `Could not explain this: ${message}`));
  }

  /** Called for each event from the backend. */
  update(ev: ExplainEvent, language: string) {
    this.dir = RTL.has(language) ? 'rtl' : 'ltr';
    if (ev.type === 'provisional') this.showExplanation(ev.explanation, true);
    else if (ev.type === 'completed') this.showExplanation(ev.explanation, false);
    else if (ev.type === 'failed') this.showError(ev.message);
  }

  private showExplanation(x: Explanation, pending: boolean) {
    const scope = x.scope === 'notice-only' ? 'From this notice only' : 'From this notice and the linked policies';
    const parts: Node[] = [el('span', { class: 'tag', textContent: pending ? `${scope} (reading the policies…)` : scope }), el('p', {}, x.summary)];
    for (const f of x.findings) {
      if (f.status === 'not-addressed' && !f.answer) continue;
      parts.push(el('div', {}, el('span', { class: 'q' }, f.question), el('span', { class: 'status' }, f.status), el('div', {}, f.answer)));
      f.citations.forEach((c) => parts.push(el('blockquote', {}, `“${c.quote}”`)));
    }
    if (x.openQuestions.length) parts.push(el('div', {}, el('strong', {}, 'Left open'), el('ul', {}, ...x.openQuestions.map((q) => el('li', {}, q)))));
    const read = x.sources.filter((s) => s.kind === 'policy');
    if (read.length) {
      parts.push(el('div', { class: 'note' }, 'Read: ', ...read.flatMap((s, i) => { const a = el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', textContent: new URL(s.url).pathname }); return i ? [', ', a] : [a]; }), x.sources.some((s) => s.excerpted) ? ' (long documents were read in part)' : ''));
    }
    if (x.unreadLinks.length) parts.push(el('div', { class: 'note' }, `Could not read: ${x.unreadLinks.map((u) => `${u.url} (${u.reason})`).join('; ')}`));
    parts.push(el('div', { class: 'note' }, 'This is an explanation of what the documents say, not advice. You decide using the site’s own controls.'));
    this.frame(...parts);
  }
}
