import { QUESTIONS, type FindingStatus, type QuestionId } from './types.ts';

// Score rules v0.1: the five questions, 0, 1 or 2 points each, added up to a score out of 10.
// The model only reports facts, each backed by a checked quote; these fixed rules turn facts into points, so every
// site is marked the same way. No quote, no points: an unread or unchecked answer is "not checked", never good.

export const SCORE_RULES_VERSION = '0.1';

export type Points = 0 | 1 | 2;
export type Band = 'be-careful' | 'not-great' | 'mixed' | 'fairly-good' | 'very-good';

export interface Score {
  rules: string;
  /** 0 to 10, one decimal. Null when fewer than three questions could be checked. */
  value: number | null;
  band: Band | null;
  points: Record<QuestionId, Points | null>;
  /** How many of the five questions could be checked. */
  checked: number;
  coverage: 'full' | 'partial' | 'low';
  /** A serious problem that limits the score however well the rest did. */
  cap?: { value: number; reason: 'ads-without-choice' };
}

/** The facts the model is asked for, per question. The prompt describes them in the same words. */
export const FACT_GUIDE = `Each finding also has "facts": what its quotes show, as a flat object with exactly these keys for that question:
- In the "collected" finding: "facts": {"detail": "specific"} when they name kinds of information (email, location, photos), or {"detail": "vague"} when they only say "information" or "data".
- In the "use" finding: "facts": {"purposes": "named" or "general", "ads": true or false, "adsOptOut": true or false}. "ads" is true only when a quote says they use it for advertising, ad profiling, or sell it. "adsOptOut" is true when the documents say you can turn that off.
- In the "shared" finding: "facts": {"recipients": "named" (company names) or "categories" (kinds, like "service providers") or "vague" (only "partners" or "others"), "forAds": true or false, "optOut": true or false}. "forAds" is true only when a quote says they share or sell it for advertising; "optOut" is true when you can stop that.
- In the "retention" finding: "facts": {"rule": "period"} for a time or a clear rule ("30 days", "until you close your account"), or {"rule": "as-needed"} for "as long as necessary" and similar.
- In the "choices" finding: "facts": {"sayNo": true or false, "delete": true or false}. "sayNo": you can refuse, opt out or take back consent. "delete": you can delete or see your information.
Do not nest "facts" under the question name. For "not-addressed" give "facts": {}.`;

const lower = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : v);
const bool = (v: unknown) => (typeof v === 'boolean' ? v : v === 'true' ? true : v === 'false' ? false : undefined);

/** Points for one question from its facts, or null when the facts are missing or malformed. */
export function pointsFromFacts(q: QuestionId, facts: unknown): { points: Points; adsWithoutChoice: boolean } | null {
  let f = (facts && typeof facts === 'object' ? facts : {}) as Record<string, unknown>;
  // Models often wrap the facts in the question's name: {"collected": {"detail": "specific"}}.
  const wrapped = f[q];
  if (wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped)) f = wrapped as Record<string, unknown>;
  switch (q) {
    case 'collected': {
      const d = lower(f.detail);
      return d === 'specific' ? { points: 2, adsWithoutChoice: false } : d === 'vague' ? { points: 1, adsWithoutChoice: false } : null;
    }
    case 'use': {
      const purposes = lower(f.purposes);
      const ads = bool(f.ads);
      const optOut = bool(f.adsOptOut);
      if ((purposes !== 'named' && purposes !== 'general') || ads === undefined) return null;
      if (ads && !optOut) return { points: 0, adsWithoutChoice: true };
      if (ads || purposes === 'general') return { points: 1, adsWithoutChoice: false };
      return { points: 2, adsWithoutChoice: false };
    }
    case 'shared': {
      const who = lower(f.recipients);
      const forAds = bool(f.forAds);
      const optOut = bool(f.optOut);
      if ((who !== 'named' && who !== 'categories' && who !== 'vague') || forAds === undefined) return null;
      if (forAds && !optOut) return { points: 0, adsWithoutChoice: true };
      if (who === 'vague') return { points: 0, adsWithoutChoice: false };
      if (who === 'categories' || forAds) return { points: 1, adsWithoutChoice: false };
      return { points: 2, adsWithoutChoice: false };
    }
    case 'retention': {
      const rule = lower(f.rule);
      return rule === 'period' ? { points: 2, adsWithoutChoice: false } : rule === 'as-needed' ? { points: 1, adsWithoutChoice: false } : null;
    }
    case 'choices': {
      const sayNo = bool(f.sayNo);
      const del = bool(f.delete);
      if (sayNo === undefined && del === undefined) return null;
      const n = (sayNo ? 1 : 0) + (del ? 1 : 0);
      return { points: n as Points, adsWithoutChoice: false };
    }
  }
}

export interface ScoreInput {
  question: QuestionId;
  status: FindingStatus;
  /** Quotes that were checked against the documents. */
  verifiedQuotes: number;
  facts: unknown;
  /** The model answered this question at all. */
  answered: boolean;
}

/**
 * Points per question, then the score. A question scores only with a checked quote, except "they do not say",
 * which scores 0 when the documents were read in full. When only parts of long documents were read, an absent
 * answer is "not checked", because it may be in the part that was left out.
 */
export function scoreFindings(inputs: ScoreInput[], readInFull: boolean): Score {
  const points = Object.fromEntries(QUESTIONS.map((q) => [q, null])) as Record<QuestionId, Points | null>;
  let adsWithoutChoice = false;
  for (const i of inputs) {
    if (!i.answered) continue;
    if (i.status === 'not-addressed') {
      if (readInFull) points[i.question] = 0;
      continue;
    }
    if (i.verifiedQuotes === 0) continue;
    const p = pointsFromFacts(i.question, i.facts);
    if (!p) continue;
    points[i.question] = p.points;
    adsWithoutChoice ||= p.adsWithoutChoice;
  }
  const scored = QUESTIONS.map((q) => points[q]).filter((p): p is Points => p !== null);
  const checked = scored.length;
  const coverage = checked >= 4 ? 'full' : checked === 3 ? 'partial' : 'low';
  if (coverage === 'low') return { rules: SCORE_RULES_VERSION, value: null, band: null, points, checked, coverage };
  let value = Math.round((scored.reduce<number>((a, b) => a + b, 0) / (2 * checked)) * 100) / 10;
  // A cap is reported only when it lowered the score; a score already below it needs no note.
  const cap = adsWithoutChoice && value > 4 ? ({ value: 4, reason: 'ads-without-choice' } as const) : undefined;
  if (cap) value = cap.value;
  return { rules: SCORE_RULES_VERSION, value, band: bandFor(value), points, checked, coverage, ...(cap ? { cap } : {}) };
}

export function bandFor(value: number): Band {
  if (value <= 2) return 'be-careful';
  if (value <= 4) return 'not-great';
  if (value <= 6) return 'mixed';
  if (value <= 8) return 'fairly-good';
  return 'very-good';
}
