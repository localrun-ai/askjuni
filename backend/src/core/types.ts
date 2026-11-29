import type { Score } from './score.ts';
// Domain types. Nothing here knows about HTTP, MCP, WebSocket, a browser, or a model vendor.

export const QUESTIONS = ['collected', 'use', 'shared', 'retention', 'choices'] as const;
export type QuestionId = (typeof QUESTIONS)[number];

/** What the extension (or any other client) sends: only the notice, never form values or account data. */
export interface ConsentNotice {
  text: string;
  choices: string[];
  policyLinks: string[];
  pageUrl?: string;
  /** "site" when there is no consent prompt, only a site's pages to read (the website's address check). */
  kind?: 'prompt' | 'site';
}

export interface ExplainRequest {
  notice: ConsentNotice;
  /** BCP 47 tag for the explanation, for example "en" or "de". */
  language: string;
}

/** A fetched document. `text` is the exact source text that citations are checked against. */
export interface SourceDocument {
  id: string;
  url: string;
  kind: 'notice' | 'policy';
  text: string;
  fetchedAt: string;
}

export interface Citation {
  documentId: string;
  /** Must appear verbatim in the document's text. Unverifiable quotes are removed. */
  quote: string;
}

export type FindingStatus = 'stated' | 'unclear' | 'not-addressed';

export interface Finding {
  question: QuestionId;
  status: FindingStatus;
  answer: string;
  citations: Citation[];
}

export type Scope = 'notice-only' | 'notice-and-policies';

export interface Explanation {
  /** Short overlay text. */
  summary: string;
  findings: Finding[];
  /** Questions the documents leave unanswered, always shown. An empty list is a result in itself. */
  openQuestions: string[];
  /** What was actually read, and what could not be read. */
  sources: { id: string; url: string; kind: SourceDocument['kind']; discovered?: boolean; excerpted?: boolean }[];
  unreadLinks: { url: string; reason: string }[];
  scope: Scope;
  language: string;
  /** Points per question and a score out of 10 (score rules v0.1). Absent on the quick first result. */
  score?: Score;
}

/** Progress events. Every transport can map these: a one-shot reply uses the last one, a stream forwards all. */
export type ExplainEvent =
  | { type: 'started' }
  | { type: 'provisional'; explanation: Explanation }
  | { type: 'policy'; url: string; ok: boolean; reason?: string }
  | { type: 'completed'; explanation: Explanation }
  | { type: 'failed'; code: ErrorCode; message: string };

export type ErrorCode = 'invalid-request' | 'model-error' | 'cancelled' | 'internal';
