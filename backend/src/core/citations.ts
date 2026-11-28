import type { Citation, SourceDocument } from './types.ts';

/** Same text for comparison: lower case, straight quotes, one space, no space before punctuation. */
const norm = (s: string) =>
  s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/ ([,.;:!?)])/g, '$1')
    .trim()
    .toLowerCase();

const MIN_SEGMENT = 12;

/**
 * A citation holds when its quote appears in the named document. A quote shortened with "..." is split at the
 * ellipsis, and every piece must appear in the document, in order. Pieces under 12 characters are not evidence
 * and are ignored, but a quote with no piece of that size never holds.
 */
export function citationHolds(c: Citation, docs: Map<string, SourceDocument>): boolean {
  const doc = docs.get(c.documentId);
  if (!doc) return false;
  const pieces = norm(c.quote)
    .split(/\.{3,}|\u2026|\[\s*\.\.\.\s*\]/)
    .map((p) => p.trim().replace(/^[.,;:\s]+|[.,;:\s]+$/g, ''))
    .filter((p) => p.length >= MIN_SEGMENT);
  if (pieces.length === 0) return false;
  const text = norm(doc.text);
  let from = 0;
  for (const p of pieces) {
    const at = text.indexOf(p, from);
    if (at < 0) return false;
    from = at + p.length;
  }
  return true;
}
