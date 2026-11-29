// Package render reads pages that need JavaScript, in one long-lived headless
// browser. Adapted for AskJuni from the author's earlier "stack" renderer.
//
// Speed: the browser is started once and kept warm. Each page gets a fresh,
// private browser context (no cookies, storage or cache shared between pages),
// which is disposed afterwards. Images, fonts and media are never downloaded,
// and the page is read as soon as its text stops changing instead of after a
// fixed wait.
//
// Safety: a page's JavaScript is untrusted. Chromium resolves no names itself
// and reaches the network only through a local proxy that accepts HTTPS
// CONNECT to port 443 and dials only addresses that pass the same public-address
// check as the plain fetcher. The browser is restarted after a number of pages,
// so nothing lives in it for long.
package render

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/chromedp/cdproto/fetch"
	"github.com/chromedp/cdproto/network"
	"github.com/chromedp/chromedp"
	"github.com/localrun-ai/askjuni/reader/internal/ssrf"
)

type Config struct {
	ChromePath string
	// Timeout for one page, from navigation to read. Default 12 s.
	Timeout time.Duration
	// Concurrency is how many pages render at once. Default 4 (two checks of three policy pages each mostly fit).
	Concurrency int
	// Recycle restarts the browser after this many pages. Default 200.
	Recycle int
	// MaxBytes caps each proxied connection in each direction. Default 8 MiB.
	MaxBytes int64
	// Dial connects the proxy to a destination. Default ssrf.DialPublic; tests only may replace it.
	Dial func(ctx context.Context, network, address string) (net.Conn, error)
}

// Page is a rendered page: where it ended up, its title and its HTML after scripts ran.
type Page struct {
	URL   string
	Title string
	HTML  string
}

type Browser struct {
	cfg      Config
	sem      chan struct{}
	proxy    *http.Server
	proxyURL string

	mu            sync.Mutex
	browserCtx    context.Context
	stopBrowser   func()
	pagesRendered int
}

// New starts the proxy and the browser, so the first page is as fast as the rest.
func New(cfg Config) (*Browser, error) {
	if cfg.ChromePath == "" {
		return nil, errors.New("render: no browser path")
	}
	if cfg.Timeout <= 0 {
		cfg.Timeout = 12 * time.Second
	}
	if cfg.Concurrency <= 0 {
		cfg.Concurrency = 4
	}
	if cfg.Recycle <= 0 {
		cfg.Recycle = 200
	}
	if cfg.MaxBytes <= 0 {
		cfg.MaxBytes = 8 << 20
	}
	if cfg.Dial == nil {
		cfg.Dial = func(ctx context.Context, network, address string) (net.Conn, error) {
			return ssrf.DialPublic(ctx, network, address, ssrf.NetResolver{}, 3*time.Second)
		}
	}
	b := &Browser{cfg: cfg, sem: make(chan struct{}, cfg.Concurrency)}
	if err := b.startProxy(); err != nil {
		return nil, err
	}
	b.mu.Lock()
	_, err := b.browserLocked()
	b.mu.Unlock()
	if err != nil {
		b.Close()
		return nil, err
	}
	return b, nil
}

func (b *Browser) Close() {
	b.mu.Lock()
	if b.stopBrowser != nil {
		b.stopBrowser()
		b.stopBrowser = nil
	}
	b.mu.Unlock()
	if b.proxy != nil {
		_ = b.proxy.Close()
	}
}

// browserLocked returns the running browser, starting or restarting it when needed. Callers hold b.mu.
func (b *Browser) browserLocked() (context.Context, error) {
	if b.browserCtx != nil && b.browserCtx.Err() == nil && b.pagesRendered < b.cfg.Recycle {
		return b.browserCtx, nil
	}
	if b.stopBrowser != nil {
		b.stopBrowser()
	}
	opts := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.ExecPath(b.cfg.ChromePath),
		chromedp.ProxyServer(b.proxyURL),
		chromedp.Flag("disable-quic", true),
		chromedp.Flag("disable-background-networking", true),
		chromedp.Flag("disable-sync", true),
		chromedp.Flag("no-first-run", true),
		chromedp.Flag("no-default-browser-check", true),
		chromedp.Flag("blink-settings", "imagesEnabled=false"),
		// Chromium must reach the loopback proxy, and nothing else by name. All
		// destination DNS happens in the proxy, through the public-address check.
		chromedp.Flag("host-resolver-rules", "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"),
	)
	allocCtx, allocCancel := chromedp.NewExecAllocator(context.Background(), opts...)
	browserCtx, browserCancel := chromedp.NewContext(allocCtx)
	if err := chromedp.Run(browserCtx); err != nil { // starts the browser now
		browserCancel()
		allocCancel()
		return nil, err
	}
	b.browserCtx = browserCtx
	b.stopBrowser = func() { browserCancel(); allocCancel() }
	b.pagesRendered = 0
	return browserCtx, nil
}

// Render opens the page in a fresh private context, lets its scripts run until its text settles, and returns the HTML.
func (b *Browser) Render(ctx context.Context, rawURL string) (Page, error) {
	select {
	case b.sem <- struct{}{}:
	case <-ctx.Done():
		return Page{}, ctx.Err()
	}
	defer func() { <-b.sem }()

	b.mu.Lock()
	browserCtx, err := b.browserLocked()
	if err == nil {
		b.pagesRendered++
	}
	b.mu.Unlock()
	if err != nil {
		return Page{}, err
	}

	tabCtx, closeTab := chromedp.NewContext(browserCtx, chromedp.WithNewBrowserContext())
	defer closeTab()
	tabCtx, cancel := context.WithTimeout(tabCtx, b.cfg.Timeout)
	defer cancel()
	stop := context.AfterFunc(ctx, cancel) // the caller giving up stops the render too
	defer stop()

	chromedp.ListenTarget(tabCtx, func(event any) {
		paused, ok := event.(*fetch.EventRequestPaused)
		if !ok {
			return
		}
		allowed := RequestAllowed(paused.Request.Method, paused.Request.URL, paused.ResourceType)
		go func() {
			_ = chromedp.Run(tabCtx, chromedp.ActionFunc(func(c context.Context) error {
				if !allowed {
					return fetch.FailRequest(paused.RequestID, network.ErrorReasonBlockedByClient).Do(c)
				}
				return fetch.ContinueRequest(paused.RequestID).Do(c)
			}))
		}()
	})

	var page Page
	err = chromedp.Run(tabCtx,
		fetch.Enable(),
		chromedp.Navigate(rawURL),
		waitForSettledText(),
		chromedp.Title(&page.Title),
		chromedp.Location(&page.URL),
		chromedp.OuterHTML("html", &page.HTML, chromedp.ByQuery),
	)
	if err != nil {
		return Page{}, err
	}
	return page, nil
}

// waitForSettledText polls the page's visible text and returns once it has stopped changing,
// or after about six seconds. Pages built by scripts usually settle well within a second.
func waitForSettledText() chromedp.Action {
	return chromedp.ActionFunc(func(ctx context.Context) error {
		last, stable := -1, 0
		for i := 0; i < 40; i++ {
			var n int
			if err := chromedp.Evaluate(`document.body ? document.body.innerText.length : 0`, &n).Do(ctx); err != nil {
				return err
			}
			if n > 0 && n == last {
				stable++
				if stable >= 2 {
					return nil
				}
			} else {
				stable = 0
			}
			last = n
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(150 * time.Millisecond):
			}
		}
		return nil
	})
}

// RequestAllowed decides each request a page makes. Reading a public page needs its scripts, styles and the
// requests its scripts make (often POST for content APIs). It does not need images, fonts, media or beacons.
// Addresses are checked separately, by the proxy.
func RequestAllowed(method, rawURL string, resource network.ResourceType) bool {
	switch {
	case strings.HasPrefix(rawURL, "data:"), strings.HasPrefix(rawURL, "blob:"), strings.HasPrefix(rawURL, "about:"):
		return true
	case !strings.HasPrefix(rawURL, "https://") && !strings.HasPrefix(rawURL, "http://"):
		return false
	}
	switch resource {
	case network.ResourceTypeImage, network.ResourceTypeMedia, network.ResourceTypeFont, network.ResourceTypePing, network.ResourceTypeCSPViolationReport:
		return false
	}
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodOptions:
		return true
	}
	return false
}

// startProxy runs the one door to the network the browser has: HTTPS CONNECT to port 443 of a public address.
func (b *Browser) startProxy() error {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	maxBytes := b.cfg.MaxBytes
	b.proxy = &http.Server{ReadHeaderTimeout: 3 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect {
			http.Error(w, "proxy_connect_only", http.StatusForbidden)
			return
		}
		if _, port, err := net.SplitHostPort(r.Host); err != nil || port != "443" {
			http.Error(w, "proxy_target_blocked", http.StatusForbidden)
			return
		}
		upstream, err := b.cfg.Dial(r.Context(), "tcp", r.Host)
		if err != nil {
			http.Error(w, "proxy_address_blocked", http.StatusForbidden)
			return
		}
		hijacker, ok := w.(http.Hijacker)
		if !ok {
			upstream.Close()
			return
		}
		client, _, err := hijacker.Hijack()
		if err != nil {
			upstream.Close()
			return
		}
		_, _ = client.Write([]byte("HTTP/1.1 200 Connection Established\r\n\r\n"))
		deadline := time.Now().Add(60 * time.Second)
		_ = client.SetDeadline(deadline)
		_ = upstream.SetDeadline(deadline)
		go func() { defer client.Close(); defer upstream.Close(); _, _ = io.CopyN(upstream, client, maxBytes) }()
		go func() { defer client.Close(); defer upstream.Close(); _, _ = io.CopyN(client, upstream, maxBytes) }()
	})}
	b.proxyURL = "http://" + listener.Addr().String()
	go func() { _ = b.proxy.Serve(listener) }()
	return nil
}
