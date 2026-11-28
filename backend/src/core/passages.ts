import { QUESTIONS, type QuestionId } from './types.ts';

// Model-agnostic passage selection for long documents: split into chunks, score each chunk per question
// with keyword patterns, and send only the best chunks. Citations are still checked against the full text.

const KEYWORDS: Record<QuestionId, RegExp> = {
  collected: /\b(collect|gather|obtain|receive|information we|data we|personal (data|information)|identif|photo|selfie|biometric|device|cookie|ip address)\w*/gi,
  use: /\b(use|used|purpose|process|train|improv|analy[sz]|market|advertis|personali[sz]|legal basis|provide)\w*/gi,
  shared: /\b(share|disclos|third part|provider|vendor|partner|affiliate|sell|sale|transfer|service provider|subprocessor|recipient)\w*/gi,
  retention: /\b(retain|retention|keep|kept|store|stored|delete|deletion|erase|days|months|years|period|remove)\w*/gi,
  choices: /\b(choice|opt[- ]?out|opt[- ]?in|withdraw|consent|object|request|access|correct|rights?|decline|settings|preferences|unsubscribe|do not sell)\w*/gi,
};

export interface Passage {
  text: string;
  start: number;
}

export function chunk(text: string, size = 1400): Passage[] {
  const out: Passage[] = [];
  let i = 0;
  while (i < text.length) {
    let end = Math.min(text.length, i + size);
    if (end < text.length) {
      const stop = Math.max(text.lastIndexOf('. ', end), text.lastIndexOf('\n', end));
      if (stop > i + size / 2) end = stop + 1;
    }
    out.push({ text: text.slice(i, end).trim(), start: i });
    i = end;
  }
  return out.filter((c) => c.text);
}

/** Returns the chunks to show, in document order, within a character budget. */
export function selectPassages(text: string, budget = 14_000, perQuestion = 3): Passage[] {
  if (text.length <= budget) return [{ text, start: 0 }];
  const chunks = chunk(text);
  const keep = new Set<number>([0]); // the opening usually says who and what
  for (const q of QUESTIONS) {
    const scored = chunks
      .map((c, idx) => ({ idx, score: (c.text.match(KEYWORDS[q]) ?? []).length / Math.sqrt(c.text.length) }))
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, perQuestion);
    for (const s of scored) keep.add(s.idx);
  }
  const picked: Passage[] = [];
  let used = 0;
  for (const idx of [...keep].sort((a, b) => a - b)) {
    if (used + chunks[idx].text.length > budget) continue;
    used += chunks[idx].text.length;
    picked.push(chunks[idx]);
  }
  return picked;
}
