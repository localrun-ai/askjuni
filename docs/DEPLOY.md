# Running AskJuni

One Node process serves the website and the API.

```
cd web && npm install && npm run build        # the page, into web/dist
cd ../backend && npm install && npm run migrate
cp .env.example .env && chmod 600 .env         # then fill it in
npm start
```

## Keys

Put keys only in `backend/.env`, which git ignores. Never in the shell history, a launch file, or the repo.

```
ASKJUNI_LLM_PROVIDER=claude            # or openai, deepseek, mistral, openai-compatible
ASKJUNI_LLM_API_KEY='the key'          # single quotes if it contains a #
ASKJUNI_LLM_MODEL=the-model-name
```

Only one provider runs at a time. To compare providers, keep one env file per provider and start with `node --env-file=.env.claude ...`.

## As a service on macOS

`~/Library/LaunchAgents/com.delphi.askjuni-api.plist` runs `node --env-file-if-exists=.env --import tsx src/server.ts` from `backend/` with `PORT=4322`, `KeepAlive` and logs in `~/Library/Logs/askjuni-api.*.log`. A Cloudflare tunnel points the public name at `127.0.0.1:4322`. After a code change run `launchctl kickstart -k gui/$(id -u)/com.delphi.askjuni-api`. After a page change rebuild `web/dist`, which is served as it is.

## Limits and safety

- Rate limit per visitor address (read from `CF-Connecting-IP` only when the request comes from the local tunnel), and at most two analyses at once.
- Pages are fetched only from public addresses. The check runs inside the connection itself, so a hostile DNS answer cannot redirect it to a private address.
- The reader (`reader/`, optional) runs page JavaScript, which is untrusted, in its own process with its own network proxy. Keep it on loopback. On delphi, `~/Library/LaunchAgents/com.delphi.askjuni-reader.plist` runs `reader/bin/reader -env-file backend/.env` on `127.0.0.1:8791` with logs in `~/Library/Logs/askjuni-reader.*.log`; its settings and token are in `backend/.env`, not in the launch file. After a reader change: `cd reader && go build -trimpath -o bin/reader ./cmd/reader && launchctl kickstart -k gui/$(id -u)/com.delphi.askjuni-reader`. The API's start-up log line `Reader:` shows whether it is used.
- Reports are served for 90 days. Policy versions are kept.
