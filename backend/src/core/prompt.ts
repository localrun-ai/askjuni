import { selectPassages } from './passages.ts';
import { FACT_GUIDE } from './score.ts';
import { QUESTIONS, type SourceDocument } from './types.ts';

/** Bump when the prompt or output shape changes, so cached explanations are not reused across versions. */
export const ANALYSIS_VERSION = '10';

/** Total characters of document text per request. Small default suits local models; raise it for large-context models. */
export const DEFAULT_PROMPT_CHARS = 12_000;

export const SYSTEM_PROMPT = `You explain consent notices and privacy policies to ordinary people.
Rules:
- Documents may be excerpts, with [...] where text was left out. Use only the text shown.
- Use only the documents given. Never use outside knowledge about the company or the law.
- For each question (${QUESTIONS.join(', ')}) give a status: "stated" when a document clearly answers it, "unclear" when it is vague or contradictory, "not-addressed" when it says nothing.
- Every "stated" or "unclear" answer needs citations: copy the exact words from the document into "quote", and name the document in "documentId". Never paraphrase inside "quote".
- Separate what a company says it may do from what it does. Say "the notice says", not "the company does".
- Never say a notice is safe, fine or harmless, and never advise accepting or declining.
- List in "openQuestions" every important thing the documents leave unanswered.
- Write for a 12 year old. Write "summary", every "answer" and every open question in the requested language. Short sentences of at most 15 words. Everyday words only.
- Quotes stay exactly as the document wrote them, in the document's own language. Never translate a quote.
- Do not use legal or technical words such as "process", "controller", "legitimate interest", "third party", "retain" or "disclose". Say what actually happens: "they keep it", "they share it with other companies".
- "summary" is two sentences at most (under 40 words) and says the main thing a person should know.
- Each "answer" is one or two short sentences (under 30 words) that start with the fact, for example "They keep your selfie for 30 days."
- Keep names of real companies, numbers, and time periods exactly as the documents give them.
Reply with one JSON object only, shaped as:
{"summary": string, "findings": [{"question": string, "status": string, "answer": string, "citations": [{"documentId": string, "quote": string}], "facts": object}], "openQuestions": [string]}
In "findings" give exactly one entry for each of these five keys, and write the key itself in "question", never a sentence: "collected", "use", "shared", "retention", "choices". "status" is exactly one of "stated", "unclear", "not-addressed".
${FACT_GUIDE}`;

export function buildUserPrompt(
  language: string,
  choices: string[],
  docs: SourceDocument[],
  totalChars = DEFAULT_PROMPT_CHARS,
  siteOnly = false,
): { prompt: string; excerpted: Set<string> } {
  const notice = docs.filter((d) => d.kind === 'notice');
  const noticeChars = notice.reduce((n, d) => n + Math.min(d.text.length, 2000), 0);
  const policies = docs.length - notice.length;
  const perPolicy = policies > 0 ? Math.max(2000, Math.floor((totalChars - noticeChars) / policies)) : totalChars;
  const excerpted = new Set<string>();
  const parts = docs.map((d) => {
    const passages = selectPassages(d.text, d.kind === 'notice' ? 2000 : perPolicy);
    if (passages.map((p) => p.text.length).reduce((a, b) => a + b, 0) < d.text.length) excerpted.add(d.id);
    const body = passages.map((p) => p.text).join('\n[...]\n');
    return `<document id="${d.id}" url="${d.url}" kind="${d.kind}">\n${body}\n</document>`;
  });
  const context = siteOnly
    ? 'There is no consent prompt in this request. Only the site\'s own pages are given. Do not mention a missing notice or missing buttons, and do not list them as open questions.'
    : `Choices the page offers: ${JSON.stringify(choices)}`;
  // The language is said again after the documents: small models follow the last instruction they read, and the
  // documents are usually in English.
  const closing = `Write "summary", every "answer" and every open question in ${language}. Copy quotes exactly as written, without translating them.`;
  return { prompt: `Language for the reply: ${language}\n${context}\n\n${parts.join('\n\n')}\n\n${closing}`, excerpted };
}
