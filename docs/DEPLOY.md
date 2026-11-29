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
- The optional renderer (`ASKJUNI_RENDER_URL`, `ASKJUNI_RENDER_TOKEN`) runs page JavaScript, which is untrusted. Run it as its own service on loopback with its own egress checks, never inside the AskJuni process. On delphi it is renderd on `127.0.0.1:8790`; the start-up log line `Renderer:` shows whether it is on.
- Reports are served for 90 days. Policy versions are kept.
