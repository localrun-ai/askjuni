# reader

AskJuni's page reader: a small Go service on loopback that the backend asks for the readable text and the links of public pages. It is optional. Without it the backend reads pages itself, as plain HTML only.

What it adds:

- **Hardened fetching.** Every connection goes to an address that passed a public-address check, done inside the dial itself. IP literals, unusual ports, credentials and private networks are refused, and redirects are checked again. Connections are reused, so the pages of one site share a TLS handshake.
- **Better text.** Pages in any charset (Shift_JIS, GBK, ...) are decoded. Hidden text, scripts, navigation and footers are left out. Cookie and consent containers are kept, because policies are what AskJuni reads.
- **Links with their words**, including same-site routes found in scripts, so the backend can pick policy links on sites built with JavaScript.
- **JavaScript pages.** When a page comes back nearly empty, one warm headless browser renders it in a fresh private context: about 0.4 s for a simple page, 2 to 3 s for a heavy one. Images, fonts and media are never downloaded. The browser reaches the network only through a local proxy that allows HTTPS to public addresses.
- **Sitemap discovery.** When a home page links to no policy page, the site's robots.txt and sitemap are searched for privacy, cookie and terms pages.

A page that refuses to be read (403, 404, 410) is reported as unread. It is never retried in a browser or another way.

## API

```
POST /v1/read   {"url": "https://example.com/", "discover": true}   (Authorization: Bearer <token>)
  -> {"ok": true, "url", "finalUrl", "title", "text", "links": [{"url", "text"}], "rendered", "fromSitemap", "ms"}
  -> {"ok": false, "url", "reason": "HTTP 404", "ms"}
GET  /healthz   -> {"ok": true, "render": true}
```

## Run

```
cd reader
go build -trimpath -o bin/reader ./cmd/reader
./bin/reader -env-file ../backend/.env
```

Settings, from the environment or the env file (keys stay in `backend/.env`):

| Variable | Meaning |
| --- | --- |
| `ASKJUNI_READER_TOKEN` | Required. The backend sends it as a bearer token. Use 32 random bytes. |
| `ASKJUNI_READER_LISTEN` | Default `127.0.0.1:8791`. Keep it on loopback. |
| `ASKJUNI_READER_CHROME` | Path to Chrome or chrome-headless-shell. Without it, no JavaScript rendering. |

The backend uses the reader when `ASKJUNI_READER_URL` and `ASKJUNI_READER_TOKEN` are set, and reads pages itself whenever the reader is down.

## Checks

```
gofmt -l . && go vet ./... && go test -race ./...
READER_TEST_CHROME=/path/to/chrome go test ./internal/render   # renders a real page
```

## Origin

The fetcher, the text cleaner and the renderer's proxy are adapted from the author's earlier crawler and are released here under the same licence as the rest of AskJuni (AGPL-3.0).
