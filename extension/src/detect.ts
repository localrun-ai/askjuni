// Finds consent prompts on a page. Pure functions over a Document, so they run in tests without a browser.
// Privacy rule: only visible text, button labels and link addresses are read. Never input values.

export interface Candidate {
  id: string;
  label: string;
  text: string;
  choices: string[];
  policyLinks: string[];
}

export type VisibleFn = (el: Element) => boolean;

const CONSENT_WORDS = /(cookie|consent|gdpr|privacy|personal (data|information)|agree|accept|identity|verify|selfie|terms)/i;
const CONTAINER_HINT = /(cookie|consent|gdpr|privacy|banner|modal|dialog|popup|cmp|onetrust|didomi|usercentrics|cybot)/i;
const POLICY_LINK = /(privacy|cookie|terms|data[- ]protection|datenschutz|confidentialit)/i;
const MAX_TEXT = 4000;
const MIN_PROSE = 40;

export const defaultVisible: VisibleFn = (el) => {
  const win = el.ownerDocument.defaultView;
  if (!win) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 40 || r.height < 20) return false;
  const s = win.getComputedStyle(el);
  return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
};

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function visibleText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  // Remove anything that could hold what the user typed or hidden data.
  clone.querySelectorAll('input, textarea, select, script, style, noscript, template, [hidden], [aria-hidden="true"]').forEach((n) => n.remove());
  return clean(clone.textContent ?? '').slice(0, MAX_TEXT);
}

function choicesOf(el: Element): string[] {
  const out: string[] = [];
  el.querySelectorAll('button, [role="button"], input[type="button"], input[type="submit"], a[class*="btn" i], a[class*="button" i]').forEach((b) => {
    const label = clean(b.tagName === 'INPUT' ? (b as HTMLInputElement).value : (b.textContent ?? '')) || clean(b.getAttribute('aria-label') ?? '');
    if (label && label.length <= 60 && !out.includes(label)) out.push(label);
  });
  el.querySelectorAll('input[type="checkbox"], input[type="radio"]').forEach((c) => {
    const id = c.getAttribute('id');
    const forLabel = id ? [...el.ownerDocument.querySelectorAll('label')].find((l) => l.htmlFor === id) : undefined;
    const lab = forLabel?.textContent || c.closest('label')?.textContent || c.getAttribute('aria-label') || '';
    const label = clean(lab);
    if (label && label.length <= 160 && !out.includes(label)) out.push(label);
  });
  return out.slice(0, 12);
}

function linksOf(el: Element, base: string): string[] {
  const out: string[] = [];
  el.querySelectorAll('a[href]').forEach((a) => {
    try {
      const u = new URL(a.getAttribute('href')!, base);
      if (!/^https?:$/.test(u.protocol)) return;
      u.hash = '';
      if (POLICY_LINK.test(`${clean(a.textContent ?? '')} ${u.pathname}`) && !out.includes(u.toString())) out.push(u.toString());
    } catch {
      /* ignore bad hrefs */
    }
  });
  return out.slice(0, 5);
}

/** Candidates in page order. If several are visible the caller lets the user choose. */
export function findNotices(doc: Document, isVisible: VisibleFn = defaultVisible): Candidate[] {
  const base = doc.location?.href ?? 'https://invalid.test/';
  const found: { el: Element; cand: Omit<Candidate, 'id'> }[] = [];
  doc.querySelectorAll('[role], [aria-modal], dialog, [id], [class]').forEach((el) => {
    const hinted =
      el.matches('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]') || CONTAINER_HINT.test(`${el.id} ${el.getAttribute('class') ?? ''}`);
    if (!hinted || !isVisible(el)) return;
    const text = visibleText(el);
    if (text.length < 30 || !CONSENT_WORDS.test(text)) return;
    const choices = choicesOf(el);
    if (choices.length === 0) return;
    // A button group is not a notice: after removing the choice labels there must be a sentence left.
    const prose = choices.reduce((t, c) => t.split(c).join(' '), text).replace(/\s+/g, ' ').trim();
    if (prose.length < MIN_PROSE) return;
    found.push({ el, cand: { label: text.slice(0, 80), text, choices, policyLinks: linksOf(el, base) } });
  });
  // Keep the innermost container: drop one that merely wraps another with the same choices.
  const kept = found.filter((f) => !found.some((o) => o !== f && f.el.contains(o.el) && o.cand.choices.join('|') === f.cand.choices.join('|')));
  return kept.map((f, i) => ({ id: `n${i}`, ...f.cand }));
}

/** Fallback when nothing can be read: the user pastes the wording. */
export function candidateFromPaste(text: string, pageUrl: string): Candidate {
  const t = clean(text).slice(0, MAX_TEXT);
  return { id: 'pasted', label: t.slice(0, 80), text: t, choices: [], policyLinks: [] };
}
