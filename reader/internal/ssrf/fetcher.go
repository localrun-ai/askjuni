package ssrf

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"golang.org/x/net/idna"
)

type Resolver interface {
	LookupIPAddr(context.Context, string) ([]net.IPAddr, error)
}
type NetResolver struct{}

func (NetResolver) LookupIPAddr(ctx context.Context, host string) ([]net.IPAddr, error) {
	return net.DefaultResolver.LookupIPAddr(ctx, host)
}

type Config struct {
	TotalTimeout, ConnectTimeout, ResponseHeaderTimeout time.Duration
	MaxBodyBytes, MaxRedirects                          int64
	UserAgent                                           string
	Resolver                                            Resolver
}

// Fetcher reads public web pages. Every new connection is dialled to an address
// that passed the public-address check; connections are kept and reused, so the
// several pages of one site share a TLS handshake (AskJuni reads a site's
// privacy, cookie and terms pages at the same time).
type Fetcher struct {
	cfg       Config
	transport *http.Transport
}
type Document struct {
	URL         *url.URL
	StatusCode  int
	ContentType string
	Headers     http.Header
	Body        []byte
	Redirects   int
	Truncated   bool
}

func NewFetcher(cfg Config) *Fetcher {
	if cfg.Resolver == nil {
		cfg.Resolver = NetResolver{}
	}
	f := &Fetcher{cfg: cfg}
	f.transport = &http.Transport{
		Proxy:                 nil,
		TLSClientConfig:       &tls.Config{MinVersion: tls.VersionTLS12},
		DialContext:           f.dialContext,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          64,
		MaxIdleConnsPerHost:   4,
		IdleConnTimeout:       60 * time.Second,
		ResponseHeaderTimeout: cfg.ResponseHeaderTimeout,
		TLSHandshakeTimeout:   cfg.ConnectTimeout,
	}
	return f
}

func Normalize(raw string) (*url.URL, error) {
	if len(raw) > 2048 {
		return nil, errors.New("url_too_large")
	}
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, errors.New("invalid_url")
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, errors.New("invalid_scheme")
	}
	if u.User != nil || u.Host == "" {
		return nil, errors.New("invalid_host")
	}
	host := strings.TrimSuffix(u.Hostname(), ".")
	if host == "" {
		return nil, errors.New("invalid_host")
	}
	ascii, err := idna.Lookup.ToASCII(host)
	if err != nil {
		return nil, errors.New("invalid_host")
	}
	if ip, err := netip.ParseAddr(ascii); err == nil {
		_ = ip
		return nil, errors.New("ip_literal_blocked")
	}
	port := u.Port()
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || ((u.Scheme == "http" && n != 80) || (u.Scheme == "https" && n != 443)) {
			return nil, errors.New("port_blocked")
		}
	}
	u.Host = ascii
	if u.Path == "" {
		u.Path = "/"
	}
	u.Fragment = ""
	return u, nil
}

// HTMLTypes and TextTypes are the accept lists in use. A crawl needs more than
// HTML - robots.txt is text/plain and a sitemap is XML - and the content type is
// checked because a fetch that follows a link to a 40 MB video should be
// abandoned on the header rather than read.
var (
	HTMLTypes       = []string{"text/html", "application/xhtml+xml"}
	TextTypes       = []string{"text/plain", "text/xml", "application/xml", "application/rss+xml", "text/html"}
	JavaScriptTypes = []string{"text/javascript", "application/javascript", "application/x-javascript", "text/ecmascript", "application/ecmascript"}
	// AttachmentTypes covers exactly the extensions crawl.go now downloads
	// (pdf, doc, docx) rather than only skipping - see unreadableExtensions.
	// A server sending something else under a .pdf URL is refused on the
	// header, the same protection every other accept list here gives.
	AttachmentTypes = []string{
		"application/pdf",
		"application/msword",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	}
)

// Fetch retrieves an HTML document.
func (f *Fetcher) Fetch(ctx context.Context, raw string) (Document, error) {
	return f.FetchAs(ctx, raw, HTMLTypes)
}

// FetchAs retrieves a document, accepting only the given content types. An empty
// list accepts anything the server sends.
func (f *Fetcher) FetchAs(ctx context.Context, raw string, allowed []string) (Document, error) {
	return f.FetchAsLimit(ctx, raw, allowed, f.cfg.MaxBodyBytes)
}

// FetchAsLimit applies a smaller per-request body limit when a caller has a
// remaining aggregate budget. It never permits more than the fetcher's own
// configured ceiling.
func (f *Fetcher) FetchAsLimit(ctx context.Context, raw string, allowed []string, maxBodyBytes int64) (Document, error) {
	return f.fetchAsLimit(ctx, raw, allowed, maxBodyBytes, "")
}

// FetchAsLimitWithin refuses redirects before they make a request outside the
// caller's crawl boundary. The ordinary Fetch methods intentionally have no such
// restriction because platform detection may follow a legitimate cross-domain
// canonical redirect.
func (f *Fetcher) FetchAsLimitWithin(ctx context.Context, raw string, allowed []string, maxBodyBytes int64, boundary string) (Document, error) {
	return f.fetchAsLimit(ctx, raw, allowed, maxBodyBytes, boundary)
}

func (f *Fetcher) fetchAsLimit(ctx context.Context, raw string, allowed []string, maxBodyBytes int64, boundary string) (Document, error) {
	if maxBodyBytes <= 0 || maxBodyBytes > f.cfg.MaxBodyBytes {
		maxBodyBytes = f.cfg.MaxBodyBytes
	}
	initial, err := Normalize(raw)
	if err != nil {
		return Document{}, err
	}
	if boundary != "" && !hostInBoundary(initial.Hostname(), boundary) {
		return Document{}, errors.New("outside_boundary")
	}
	ctx, cancel := context.WithTimeout(ctx, f.cfg.TotalTimeout)
	defer cancel()
	client := &http.Client{Transport: f.transport, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if int64(len(via)) > f.cfg.MaxRedirects {
			return errors.New("redirect_limit")
		}
		next, err := Normalize(req.URL.String())
		if err != nil {
			return err
		}
		if boundary != "" && !hostInBoundary(next.Hostname(), boundary) {
			return errors.New("redirect_outside_boundary")
		}
		return nil
	}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, initial.String(), nil)
	if err != nil {
		return Document{}, errors.New("invalid_url")
	}
	req.Header.Set("User-Agent", f.cfg.UserAgent)
	req.Header.Set("Accept", acceptHeader(allowed))
	response, err := client.Do(req)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return Document{}, errors.New("timeout")
		}
		return Document{}, fmt.Errorf("fetch: %w", err)
	}
	defer response.Body.Close()
	final, err := Normalize(response.Request.URL.String())
	if err != nil {
		return Document{}, err
	}
	contentType := strings.ToLower(strings.TrimSpace(strings.Split(response.Header.Get("Content-Type"), ";")[0]))
	if !typeAllowed(contentType, allowed) {
		return Document{URL: final, StatusCode: response.StatusCode, ContentType: contentType, Headers: response.Header.Clone()}, errors.New("not_html")
	}
	body, truncated, err := readLimited(response.Body, maxBodyBytes)
	if err != nil {
		return Document{}, fmt.Errorf("read: %w", err)
	}
	return Document{URL: final, StatusCode: response.StatusCode, ContentType: contentType, Headers: response.Header.Clone(), Body: body, Truncated: truncated}, nil
}

func hostInBoundary(host, boundary string) bool {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	boundary = strings.ToLower(strings.TrimSuffix(boundary, "."))
	return boundary != "" && (host == boundary || strings.HasSuffix(host, "."+boundary))
}

// typeAllowed permits a missing Content-Type, because plenty of small hosts omit
// it and refusing them would fail the crawl on a header rather than on content.
func typeAllowed(contentType string, allowed []string) bool {
	if contentType == "" || len(allowed) == 0 {
		return true
	}
	for _, a := range allowed {
		if contentType == a {
			return true
		}
	}
	return false
}

func acceptHeader(allowed []string) string {
	if len(allowed) == 0 {
		return "*/*"
	}
	return strings.Join(allowed, ", ") + ", */*;q=0.1"
}

func readLimited(src io.Reader, limit int64) ([]byte, bool, error) {
	body, err := io.ReadAll(io.LimitReader(src, limit+1))
	if err != nil {
		return nil, false, err
	}
	if int64(len(body)) <= limit {
		return body, false, nil
	}
	return body[:limit], true, nil
}

func (f *Fetcher) dialContext(ctx context.Context, network, address string) (net.Conn, error) {
	return DialPublic(ctx, network, address, f.cfg.Resolver, f.cfg.ConnectTimeout)
}

// DialPublic resolves every address before connecting, rejects the complete
// answer if any address is non-public, and dials a validated IP directly. It is
// exported for the rendered-content proxy so Chromium never gets a less strict
// network path than the deterministic fetcher.
func DialPublic(ctx context.Context, network, address string, resolver Resolver, timeout time.Duration) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	if ip, err := netip.ParseAddr(host); err == nil {
		if blocked(ip) {
			return nil, errors.New("blocked_address")
		}
		return (&net.Dialer{Timeout: timeout}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
	}
	if resolver == nil {
		resolver = NetResolver{}
	}
	addrs, err := resolver.LookupIPAddr(ctx, host)
	if err != nil {
		return nil, err
	}
	if len(addrs) == 0 {
		return nil, errors.New("no_addresses")
	}
	for _, a := range addrs {
		ip, ok := netip.AddrFromSlice(a.IP)
		if !ok || blocked(ip) {
			return nil, errors.New("blocked_address")
		}
	}
	d := &net.Dialer{Timeout: timeout}
	var last error
	for _, a := range addrs {
		ip, _ := netip.AddrFromSlice(a.IP)
		conn, err := d.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
		last = err
	}
	return nil, last
}

// Parsed once at startup rather than on every address of every request: this
// runs on the hot path of each fetch, and re-parsing nine prefixes per address
// buys nothing.
var blockedPrefixes = func() []netip.Prefix {
	raw := []string{
		"100.64.0.0/10",   // CGNAT - real hosts live here on some networks
		"192.0.0.0/24",    // IETF protocol assignments
		"192.0.2.0/24",    // TEST-NET-1
		"198.51.100.0/24", // TEST-NET-2
		"203.0.113.0/24",  // TEST-NET-3
		"169.254.0.0/16",  // link-local, incl. cloud metadata
		"224.0.0.0/4",     // multicast
		"2001:db8::/32",   // documentation
		"fc00::/7",        // unique local
	}
	out := make([]netip.Prefix, 0, len(raw))
	for _, p := range raw {
		prefix, err := netip.ParsePrefix(p)
		if err != nil {
			panic("ssrf: bad blocked prefix " + p) // a typo here silently disables a block
		}
		out = append(out, prefix)
	}
	return out
}()

func blocked(ip netip.Addr) bool {
	// Unmap before any check. netip.Prefix.Contains deliberately does not match
	// across address families, so an IPv4-mapped IPv6 address such as
	// ::ffff:100.64.0.1 was NOT caught by the IPv4 prefixes below - four of the
	// nine ranges were bypassable. That shape is not exotic: net.ParseIP returns
	// the 16-byte form for a dotted quad, and an attacker-controlled AAAA record
	// can hand us one directly.
	//
	// The Is*() predicates above happen to handle 4-in-6 already, which is why
	// loopback and RFC1918 were never affected and the hole was easy to miss.
	ip = ip.Unmap()
	if !ip.IsValid() || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsMulticast() || ip.IsUnspecified() {
		return true
	}
	for _, prefix := range blockedPrefixes {
		if prefix.Contains(ip) {
			return true
		}
	}
	return false
}
