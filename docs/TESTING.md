# Checking explanations against real sites

Unit tests use mock models. The real check is a person reading the source beside the result.

## Run one

Start any OpenAI-compatible model server (for example llama.cpp) or set a hosted provider, then:

```
cd backend
export ASKJUNI_LLM_PROVIDER=openai-compatible
export ASKJUNI_LLM_ENDPOINT=http://127.0.0.1:8080/v1/chat/completions
export ASKJUNI_LLM_MAX_TOKENS=3000
npm run cli -- --policy https://example.com/privacy     # one policy page
npm run cli -- --site https://example.com/              # find the site's policy pages
npm run cli -- fixtures/idcheck-invented.json           # a captured notice
```

`ASKJUNI_PROMPT_CHARS` sets how much document text goes in one request (default 12000, sized for an 8k context). Raise it for larger models.

## Check every claim

For each finding marked "stated", open the cited source and confirm the quote says what the answer says. Note any case where the model overstated, missed a clear answer, or marked something unclear that the text states. A clean result must never come from a document that was not read: check "sources" and "unreadLinks".

## Sites tried so far

| Site | Path | Result |
| --- | --- | --- |
| app.dataannotation.tech privacy policy (53k characters) | `--policy` | Citations verify after fixing quote matching |
| outlier.ai | `--site` | Found privacy, cookies and terms pages, citations verify |

| toloka.ai | `--site` | Found privacy notice and terms, a wrong `/security` page also picked |
| surgehq.ai | `--site` | Found privacy (on a sibling subdomain), cookie and terms pages. Showed that "absent" claims from excerpts need wording as "not found in the parts we read" (fixed) |
| withpersona.com, remotasks.com | `--site` | HTTP 403 for automated fetches. Reported as unread, not worked around |
| kaggle.com | `--site` | Home page has no policy links in its HTML. The reader renders it and finds the cookies, privacy and terms links from the rendered page (2.5 s); before the reader, `/privacy` was guessed (2026-11-29) |
| stuff.co.nz | `--site` | Works since the reader (2026-11-29): the rendered home page links its real policy pages under `/about-us/...`. The guessed `/privacy-policy` answers 410 Gone. First check 29.7 s, repeat 0.08 s |

Add each new site here with what went wrong, so fixes are tied to real cases.

## Try the extension

```
cd backend && npm start                       # API on 127.0.0.1:4330 for development, with .env filled in; the live service uses 4322
cd extension && npm install && npm run build
```

In Chrome open `chrome://extensions`, turn on Developer mode, choose Load unpacked and pick `extension/dist`. On a page with a consent prompt, click the AskJuni toolbar icon. If no prompt is found, or several are, the overlay asks you to pick one or paste its wording.

`npm test` in `extension/` checks prompt detection, including that input values never leave the page. `npm run build -- --test-host <url pattern>` builds `dist-test` with one extra host permission, so a browser automation test can run the content script without a toolbar click. This was used to check the full path in a real Chromium on 2026-11-28.
