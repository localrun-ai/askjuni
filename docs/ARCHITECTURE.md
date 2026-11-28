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

`ASKJUNI_LLM_PROVIDER` (`openai`, `claude`, `deepseek`, `mistral`, `openai-compatible`), `ASKJUNI_LLM_MODEL`, `ASKJUNI_LLM_API_KEY`, `ASKJUNI_LLM_ENDPOINT` (openai-compatible only), `ASKJUNI_LLM_MAX_TOKENS`.

## Planned, in order

1. Real test notices and a check of every claim against the source text.
2. Postgres and Redis behind `ReportStore`, with versioned policy history.
3. REST transport, then streaming (server sent events or WebSocket), then MCP, then A2A.
4. A stronger crawler behind `PolicyFetcher`.
5. The browser extension and the report page.
