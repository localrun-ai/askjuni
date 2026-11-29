# Architecture

AskJuni is built as a core library with thin transports around it. Anything that talks to the outside world sits behind an interface, so a new protocol or provider is an added file, not a change to the core.

```
extension / CLI / REST / MCP / A2A / WebSocket      transports (src/transports)
                    |
              ExplainService                         use case (src/core/explain.ts)
                    |
   LLMClient    PolicyFetcher    ReportStore         ports (src/core/ports.ts)
       |             |                |
 src/llm/*     src/adapters/*    src/adapters/*      adapters
```

## Rules

- `src/core` imports nothing from transports or adapters, and knows no HTTP, no browser, and no model vendor.
- A transport only converts its wire format to `ExplainRequest` and `ExplainEvent` back to its own format. It holds no logic.
- One use case, two shapes: `explain()` yields progress events (streaming, WebSocket, server sent events), and `explainOnce()` returns the final result (REST, MCP tool call, A2A task).
- Models are swappable through `LLMClient`. Providers are JSON schemas in `src/llm/schemas` (the approach from hyni_ts, MIT, see `src/llm/NOTICE`). Local servers use the `openai-compatible` provider.

## Trust rules in the core

- A citation holds only if its quote appears verbatim in the named document. Others are dropped and the finding becomes "unclear".
- Results never say a notice is safe. A clean result uses one fixed sentence, and the summary shows what was read and what could not be read.
- The model never sees form values, account data or unrelated page content, because the request type cannot carry them.

## Configuration

`ASKJUNI_LLM_PROVIDER` (`openai`, `claude`, `deepseek`, `mistral`, `openai-compatible`), `ASKJUNI_LLM_MODEL`, `ASKJUNI_LLM_API_KEY`, `ASKJUNI_LLM_ENDPOINT` (openai-compatible only), `ASKJUNI_LLM_MAX_TOKENS`, `ASKJUNI_LLM_THINKING` (openai-compatible only, off by default).

## Reading pages

- Pages are read by the reader service (`reader/`, Go), when `ASKJUNI_READER_URL` and `ASKJUNI_READER_TOKEN` are set. It fetches plain HTML first (well under a second for a whole site, policy pages at the same time), decodes any charset, returns the text and every same-site link with its words, and renders a page in a warm headless browser only when it comes back nearly empty (about 0.4 s for a simple page, 2 to 3 s for a heavy one). See `reader/README.md`.
- When a home page links to no policy page, the reader also searches the site's robots.txt and sitemap. After that, `/privacy` and `/privacy-policy` are tried; a guessed page is used only if it differs from the home page and talks about personal data.
- Without the reader, or while it is down, the backend reads pages itself as plain HTML, with the same private-address block.
- A page that refuses the read (403, 404, 410, a private address) is never retried in a browser or another way. A site that blocks automated reads stays unread.
- Pages that were read are reused for 6 hours (`ASKJUNI_PAGE_TTL_SECONDS`, 0 turns it off), in Redis when it is set up, otherwise in memory. A repeat check then answers from the saved report in under a tenth of a second. A policy that changes within that window is noticed on the first read after it.
- Almost all of the time of a first check is the model, not reading the pages. Local models answer without a "thinking" phase (`ASKJUNI_LLM_THINKING=on` keeps it), which roughly halves the time with Qwen3 8B and gave answers that were as good or better in our checks.

## Score (rules v0.1, draft)

- Each of the five questions gets 0, 1 or 2 points, added up to a score out of 10 (`src/core/score.ts`). The model only reports facts per question (for example whether purposes are named, whether data is used for ads and whether you can turn that off), each finding backed by a checked quote. Fixed rules in code turn facts into points, so every site is marked the same way.
- No checked quote, no points. "They do not say" scores 0 only when the documents were read in full; when only parts were read it is "not checked". Fewer than three checked questions give no number. Using or sharing for ads with no way to say no caps the score at 4, and the cap is shown only when it lowered the score.
- The score describes what the pages say. It never says a site is safe and never advises accepting, rejecting or sharing. The exact rules are shown under every score, in every language.
- The small local model does not always give the same facts on repeat runs; repeatability needs measuring before the score is trusted.

## Languages

- Eight languages: English, Simplified Chinese, Spanish, German, French, Japanese, Hindi and Portuguese (`src/core/languages.ts`). Anything else is answered in English.
- The fixed sentences and the list of reassuring words exist per language (`src/core/wording.ts`). The model is told the language at the start and again after the documents, and quotes stay in the document's own language so they can still be checked.
- The language is part of the report key, so each language is cached on its own. See `docs/TRANSLATING.md`.

## Storage

- **Postgres** (`migrations/`, run with `npm run migrate` in `backend/`) holds public policy text once per distinct content (deduplicated by hash), a timeline of every observation of each policy URL, and the finished reports as JSONB. UTF8 end to end.
- **Redis** sits in front of Postgres for hot reports. Reads go Redis, then Postgres, refilling Redis. Writes go to Postgres first. If Redis is down or restarted, answers still come from Postgres.
- The report key covers the notice, the language, the analysis version and the hash of the exact policy text that was read, so a changed policy never returns an old explanation.
- **Retention.** Policy versions are kept, because comparing versions is the point, and an unchanged policy is logged at most once a day. Redis entries last 24 hours. Finished reports are served for 90 days (`ASKJUNI_REPORT_TTL_DAYS`), then regenerated on the next request, and deleted by a daily prune (`npm run prune` runs it by hand). The notice text a person sends is never stored on its own, only the finished explanation, which can quote it.
- Choose storage with `ASKJUNI_DATABASE_URL` and `ASKJUNI_REDIS_URL`. With neither set the server keeps results in memory only.
- Integration tests use a local database named `askjuni_test` and skip when it is not reachable.

## Planned, in order

1. More real notices, with every claim checked against the source text (see `docs/TESTING.md`).
2. Policy monitoring: a jobs table and a scheduled refresh that compares versions.
3. MCP, then A2A, then WebSocket, as sibling transports.
4. A stronger crawler behind `PolicyFetcher` for scheduled refreshes (robots rules, ETag and Last-Modified). Rendering for JavaScript pages is done.
5. The report page on the website, and the jurisdiction context.
