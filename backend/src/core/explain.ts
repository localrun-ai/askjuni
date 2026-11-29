import { createHash } from 'node:crypto';
import { citationHolds } from './citations.ts';
import { GUESSED_PRIVACY_PATHS, looksLikePrivacyPolicy, pickPolicyLinks } from './discover.ts';
import { ANALYSIS_VERSION, SYSTEM_PROMPT, buildUserPrompt } from './prompt.ts';
import type { Clock, LLMClient, PolicyArchive, PolicyFetcher, ReportStore } from './ports.ts';

type FetchResult = Awaited<ReturnType<PolicyFetcher['fetch']>>;
import {
  QUESTIONS,
  type ErrorCode,
  type ExplainEvent,
  type ExplainRequest,
  type QuestionId,
  type Explanation,
  type Finding,
  type FindingStatus,
  type SourceDocument,
} from './types.ts';
import { LANGUAGE_NAME, resolveLanguage } from './languages.ts';
import { scoreFindings, type ScoreInput } from './score.ts';
import { soundsReassuring, wordsFor } from './wording.ts';

const MAX_LINKS = 5;
const MAX_NOTICE_CHARS = 8_000;

export class ExplainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface ExplainDeps {
  llm: LLMClient;
  /** Characters of document text per request. See DEFAULT_PROMPT_CHARS. */
  promptChars?: number;
  fetcher: PolicyFetcher;
  store?: ReportStore;
  archive?: PolicyArchive;
  clock?: Clock;
}

const STATUSES: FindingStatus[] = ['stated', 'unclear', 'not-addressed'];

/** Maps whatever the model wrote in "question" to one of the five keys, or undefined. Accepts the key or a plain-word question. */
export function resolveQuestion(raw: unknown): QuestionId | undefined {
  const t = String(raw ?? '').trim().toLowerCase();
  if ((QUESTIONS as readonly string[]).includes(t)) return t as QuestionId;
  if (/(retain|retention|how long|keep|stor(e|ed)|delete)/.test(t)) return 'retention';
  if (/(shar|disclos|third|who else|who gets|sell)/.test(t)) return 'shared';
  if (/(choice|choose|opt|change|control|withdraw|reject|decline)/.test(t)) return 'choices';
  if (/(collect|take|gather|what data|what information|what they)/.test(t)) return 'collected';
  if (/(use|purpose|do with|why)/.test(t)) return 'use';
  return undefined;
}

/**
 * The use case. Transports (CLI, REST, MCP, A2A, WebSocket, the extension) call explain() or explainOnce()
 * and map the events to their own format. No transport detail belongs in this file.
 */
export class ExplainService {
  constructor(private readonly deps: ExplainDeps) {}

  async explainOnce(req: ExplainRequest, signal?: AbortSignal): Promise<Explanation> {
    for await (const event of this.explain(req, signal)) {
      if (event.type === 'completed') return event.explanation;
      if (event.type === 'failed') throw new ExplainError(event.code, event.message);
    }
    throw new ExplainError('internal', 'The explanation ended without a result.');
  }

  async *explain(req: ExplainRequest, signal?: AbortSignal): AsyncGenerator<ExplainEvent> {
    const invalid = validate(req);
    if (invalid) {
      yield { type: 'failed', code: 'invalid-request', message: invalid };
      return;
    }
    // One of the supported languages, so the fixed sentences, the model's words and the cache key all agree.
    req = { ...req, language: resolveLanguage(req.language) };
    yield { type: 'started' };

    const now = (this.deps.clock?.now() ?? new Date()).toISOString();
    const notice: SourceDocument = {
      id: 'notice',
      url: req.notice.pageUrl ?? 'notice',
      kind: 'notice',
      text: req.notice.text.slice(0, MAX_NOTICE_CHARS),
      fetchedAt: now,
    };

    let links = [...new Set(req.notice.policyLinks)].slice(0, MAX_LINKS);
    const discovered = new Set<string>();
    const unread: Explanation['unreadLinks'] = [];
    const prefetched = new Map<string, FetchResult>();
    if (links.length === 0 && req.notice.pageUrl && /^https?:/i.test(req.notice.pageUrl)) {
      // No links on the notice: look for the site's own policy pages and label them as general site information.
      const page = await this.deps.fetcher.fetch(req.notice.pageUrl, signal, { discover: true });
      if (page.ok && page.links) links = pickPolicyLinks(page.finalUrl, page.links, 3);
      if (page.ok && links.length === 0) {
        // No policy links in the page (often one built by JavaScript): try the usual privacy addresses.
        for (const path of GUESSED_PRIVACY_PATHS) {
          if (signal?.aborted) break;
          const url = new URL(path, page.finalUrl).toString();
          const res = await this.deps.fetcher.fetch(url, signal);
          if (res.ok && looksLikePrivacyPolicy(res.text, page.text)) {
            links = [url];
            prefetched.set(url, res);
            break;
          }
        }
      }
      links.forEach((l) => discovered.add(l));
    }
    if (links.length > 0) {
      yield { type: 'provisional', explanation: provisional(req, [notice], []) };
    }

    // All policy pages are fetched at once and reported in order, so the slowest page sets the wait, not the sum.
    const pending = links.map(
      (url): Promise<FetchResult> =>
        prefetched.has(url)
          ? Promise.resolve(prefetched.get(url)!)
          : this.deps.fetcher.fetch(url, signal).catch((e) => ({ ok: false as const, reason: e instanceof Error ? e.message : 'fetch failed' })),
    );
    const docs: SourceDocument[] = [notice];
    for (const [i, url] of links.entries()) {
      if (signal?.aborted) {
        yield { type: 'failed', code: 'cancelled', message: 'Cancelled.' };
        return;
      }
      const res = await pending[i];
      if (res.ok) {
        docs.push({ id: `policy-${docs.length}`, url: res.finalUrl, kind: 'policy', text: res.text, fetchedAt: now });
        if (discovered.has(url)) discovered.add(res.finalUrl);
        await this.deps.archive?.record({ url, finalUrl: res.finalUrl, text: res.text }).catch(() => undefined);
        yield { type: 'policy', url, ok: true };
      } else {
        unread.push({ url, reason: res.reason });
        yield { type: 'policy', url, ok: false, reason: res.reason };
      }
    }

    // The key covers the exact policy text that was read, so a changed policy never returns an old explanation.
    const cacheKey = this.deps.store ? cacheKeyFor(req, docs, this.deps.llm.id) : undefined;
    if (cacheKey) {
      const hit = await this.deps.store!.get(cacheKey).catch(() => undefined);
      if (hit) {
        yield { type: 'completed', explanation: JSON.parse(hit) as Explanation };
        return;
      }
    }

    let raw: unknown;
    let excerpted = new Set<string>();
    try {
      const built = buildUserPrompt(LANGUAGE_NAME[resolveLanguage(req.language)], req.notice.choices, docs, this.deps.promptChars, req.notice.kind === 'site');
      excerpted = built.excerpted;
      raw = await this.deps.llm.completeJson({ system: SYSTEM_PROMPT, user: built.prompt, signal });
    } catch (e) {
      if (signal?.aborted) yield { type: 'failed', code: 'cancelled', message: 'Cancelled.' };
      else yield { type: 'failed', code: 'model-error', message: e instanceof Error ? e.message : String(e) };
      return;
    }

    let explanation: Explanation;
    try {
      explanation = assemble(raw, req, docs, unread, discovered, excerpted);
    } catch (e) {
      yield { type: 'failed', code: e instanceof ExplainError ? e.code : 'internal', message: e instanceof Error ? e.message : 'Could not read the answer.' };
      return;
    }
    if (cacheKey) await this.deps.store!.put(cacheKey, JSON.stringify(explanation)).catch(() => undefined);
    yield { type: 'completed', explanation };
  }
}

function validate(req: ExplainRequest): string | undefined {
  if (!req || typeof req !== 'object' || !req.notice) return 'A notice is required.';
  if (typeof req.notice.text !== 'string' || !req.notice.text.trim()) return 'The notice text is empty.';
  if (!Array.isArray(req.notice.choices) || !Array.isArray(req.notice.policyLinks)) return 'Choices and policy links must be lists.';
  if (typeof req.language !== 'string' || !req.language) return 'A language is required.';
  for (const link of req.notice.policyLinks) {
    try {
      const u = new URL(link);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return `Unsupported link: ${link}`;
    } catch {
      return `Invalid link: ${link}`;
    }
  }
  return undefined;
}

/** Immediate, model-free result: the visible choices, labelled as coming from the notice only. */
function provisional(req: ExplainRequest, docs: SourceDocument[], unread: Explanation['unreadLinks']): Explanation {
  const w = wordsFor(req.language);
  return {
    summary: `${w.scope['notice-only']}${w.stop}${w.pageOffers(req.notice.choices)}`,
    findings: [],
    openQuestions: [],
    sources: docs.map(({ id, url, kind }) => ({ id, url, kind })),
    unreadLinks: unread,
    scope: 'notice-only',
    language: req.language,
  };
}

function assemble(raw: unknown, req: ExplainRequest, docs: SourceDocument[], unread: Explanation['unreadLinks'], discovered: Set<string> = new Set(), excerpted: Set<string> = new Set()): Explanation {
  const w = wordsFor(req.language);
  const byId = new Map(docs.map((d) => [d.id, d]));
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawFindings = Array.isArray(obj.findings) ? obj.findings : [];
  const open: string[] = Array.isArray(obj.openQuestions) ? obj.openQuestions.filter((q): q is string => typeof q === 'string') : [];

  // If not one finding can be matched to a question, the answer was not understood. That is a failure, never "they don't say".
  if (!rawFindings.some((x) => x && typeof x === 'object' && resolveQuestion((x as Record<string, unknown>).question))) {
    throw new ExplainError('model-error', 'The reply could not be understood.');
  }

  const findings: Finding[] = [];
  const scoreInputs: ScoreInput[] = [];
  for (const q of QUESTIONS) {
    const f = rawFindings.find((x) => x && typeof x === 'object' && resolveQuestion((x as Record<string, unknown>).question) === q) as
      | Record<string, unknown>
      | undefined;
    if (!f) {
      findings.push({ question: q, status: 'not-addressed', answer: excerpted.size > 0 ? w.notFoundInParts : '', citations: [] });
      scoreInputs.push({ question: q, status: 'not-addressed', verifiedQuotes: 0, facts: undefined, answered: false });
      open.push(excerpted.size > 0 ? w.notFoundInPartsAbout(w.question[q]) : w.theyDoNotSay(w.question[q]));
      continue;
    }
    const wanted = String(f.status).trim().toLowerCase() as FindingStatus;
    let status = STATUSES.includes(wanted) ? wanted : 'unclear';
    const cites = (Array.isArray(f.citations) ? f.citations : [])
      .filter((c): c is { documentId: string; quote: string } => !!c && typeof c.documentId === 'string' && typeof c.quote === 'string')
      .filter((c) => citationHolds(c, byId));
    if (status === 'stated' && cites.length === 0) {
      status = 'unclear';
      open.push(w.couldNotCheck(w.question[q]));
    }
    let answer = typeof f.answer === 'string' ? f.answer : '';
    if (status === 'not-addressed' && excerpted.size > 0) {
      // The model saw excerpts of long documents, so "absent" can only mean "not found in what it was shown".
      answer = `${w.notFoundInParts} ${answer}`.trim();
      open.push(w.notFoundInPartsAbout(w.question[q]));
    }
    findings.push({ question: q, status, answer, citations: cites });
    scoreInputs.push({ question: q, status, verifiedQuotes: cites.length, facts: f.facts, answered: true });
  }
  // Only a scope that read policies can be scored; "read in full" means no document was cut to excerpts.
  const score = docs.length > 1 ? scoreFindings(scoreInputs, excerpted.size === 0) : undefined;

  const gaps = findings.some((f) => f.status !== 'stated') || open.length > 0;
  let summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';
  if (!summary || soundsReassuring(summary, req.language)) {
    summary = `${w.scope[docs.length > 1 ? 'notice-and-policies' : 'notice-only']}${w.stop}${w.readBelow}`;
  }
  const join = w.stop.trim() === w.stop ? '' : ' '; // no space between sentences in Chinese and Japanese
  if (!gaps) summary = `${summary}${join}${w.cleanResult}${excerpted.size > 0 ? `${join}${w.excerptNote}` : ''}`;

  return {
    summary,
    findings,
    openQuestions: [...new Set(open)],
    sources: docs.map(({ id, url, kind }) => ({ id, url, kind, ...(discovered.has(url) ? { discovered: true } : {}), ...(excerpted.has(id) ? { excerpted: true } : {}) })),
    unreadLinks: unread,
    scope: docs.length > 1 ? 'notice-and-policies' : 'notice-only',
    language: req.language,
    ...(score ? { score } : {}),
  };
}

export function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function cacheKeyFor(req: ExplainRequest, docs: SourceDocument[], llmId = ''): string {
  const h = createHash('sha256');
  h.update(JSON.stringify([ANALYSIS_VERSION, llmId, req.language, req.notice.text, req.notice.choices, docs.filter((d) => d.kind === 'policy').map((d) => hashText(d.text)).sort()]));
  return `explain:${h.digest('hex')}`;
}
