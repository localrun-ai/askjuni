import type { Citation, SourceDocument } from './types.ts';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** A citation holds only if its quote appears in the named document, ignoring whitespace and case. */
export function citationHolds(c: Citation, docs: Map<string, SourceDocument>): boolean {
  const doc = docs.get(c.documentId);
  if (!doc || !c.quote.trim()) return false;
  return norm(doc.text).includes(norm(c.quote));
}
