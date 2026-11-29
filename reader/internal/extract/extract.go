// Package extract turns fetched HTML into cleaned text, a title, and the
// internal links worth following. It is deliberately deterministic: no model, no
// database, no notion of a tenant. Same bytes in, same result out.
//
// This is the half of ingestion that decides how good the extraction can
// possibly be. A model given navigation menus and a footer repeated on every
// page will confidently summarise the boilerplate.
//
// Adapted for AskJuni from the author's earlier "stack" crawler: links carry
// their visible words, and cookie or consent containers are kept, because
// policies are what AskJuni reads.
package extract

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/url"
	"sort"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
	"golang.org/x/net/publicsuffix"
)

// Tags whose contents are never page content.
//
// Note what is NOT here: <header>. On a tradesperson's site the phone number and
// business name usually live in the header, so dropping it would discard exactly
// the facts we came for.
var skipTags = map[string]bool{
	"script":   true,
	"style":    true,
	"noscript": true,
	"svg":      true,
	"canvas":   true,
	"iframe":   true,
	"template": true,
	"form":     true,
	"nav":      true,
	"footer":   true,
}

// Class or id fragments that reliably mark chrome rather than content. Kept
// short on purpose: every entry is a guess about someone else's markup, and a
// wrong one silently deletes real information.
//
// AskJuni: "cookie", "consent" and "gdpr" are deliberately not hints here. A
// cookie or privacy policy page often wraps its whole text in such a container,
// and that text is exactly what AskJuni reads.
var chromeHints = []string{
	"breadcrumb",
	"skip-link",
	"screen-reader",
	"sr-only",
	"social-share",
	"newsletter-signup",
}

// Query parameters that identify a campaign rather than a page. Stripped so the
// same page arriving from three different links is crawled once.
var trackingParams = map[string]bool{
	"utm_source": true, "utm_medium": true, "utm_campaign": true,
	"utm_term": true, "utm_content": true, "utm_id": true,
	"gclid": true, "fbclid": true, "msclkid": true, "mc_cid": true, "mc_eid": true,
	"ref": true, "referrer": true, "source": true,
}

// LinkURLs returns just the addresses of the page's links.
func (p Page) LinkURLs() []string {
	out := make([]string, len(p.Links))
	for i, l := range p.Links {
		out[i] = l.URL
	}
	return out
}

// Link is one same-site link and its visible words (empty for links found in
// scripts or attributes).
type Link struct {
	URL  string `json:"url"`
	Text string `json:"text"`
}

// Page is the deterministic result of cleaning one fetched document.
type Page struct {
	Title string
	Text  string
	// Same-site links, canonicalised and deduplicated, with the words a person
	// sees on them (AskJuni picks policy links by those words as well as the path).
	Links []Link
	// JavaScriptLinks is the subset of Links found in inline JavaScript or
	// navigation-bearing attributes such as onclick/data-route. Keeping the
	// provenance lets the crawl report prove how an otherwise invisible route was
	// found without ever treating script source as business content.
	JavaScriptLinks []string
	// Scripts are same-site JavaScript assets that may declare more routes. They
	// are discovery inputs only: their source is never returned as profile text.
	Scripts []string
	Hash    string
}

// RegistrableDomain returns the eTLD+1, so www.example.co.nz and example.co.nz
// are recognised as the same customer while cdn.cloudflare.net is not.
//
// A public suffix list is required rather than counting dots: .co.nz means the
// naive "last two labels" rule would treat every .co.nz site as one domain.
func RegistrableDomain(host string) string {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	if host == "" {
		return ""
	}
	domain, err := publicsuffix.EffectiveTLDPlusOne(host)
	if err != nil {
		// Unlisted or malformed suffix: fall back to the host itself, which is
		// stricter than guessing and keeps the crawl on one name.
		return host
	}
	return domain
}

// SameSite reports whether two URLs belong to the same registrable domain.
func SameSite(a, b *url.URL) bool {
	da := RegistrableDomain(a.Hostname())
	return da != "" && da == RegistrableDomain(b.Hostname())
}

// Boundary returns the host suffix one crawl may read, given the host it started
// from. It is the answer to "whose website is this", and it is not always the
// registrable domain.
//
// The public suffix list only knows about suffixes someone registered as such.
// A site on a tunnel or platform host that is missing from it has a registrable
// domain shared with every other site on that host. Treating that as the
// boundary would let a read of one site walk onto a stranger's.
//
// So: a host that IS its registrable domain (with or without www) owns its
// subdomains, because shop.example.co.nz is the same business as example.co.nz.
// A host that is a subdomain of something larger owns only itself and its own
// subdomains. That is narrower than necessary for a customer who signs up with
// shop.example.co.nz, and narrow is the safe direction - the operator can rerun
// against the apex.
func Boundary(startHost string) string {
	host := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(startHost), "."))
	host = strings.TrimPrefix(host, "www.")
	if host == "" {
		return ""
	}
	if registrable := RegistrableDomain(host); registrable == host {
		return registrable
	}
	return host
}

// InBoundary reports whether a URL is within a Boundary.
func InBoundary(u *url.URL, boundary string) bool {
	if boundary == "" {
		return false
	}
	host := strings.ToLower(strings.TrimSuffix(u.Hostname(), "."))
	return host == boundary || strings.HasSuffix(host, "."+boundary)
}

// CanonicalURL produces a stable key for a page, so the same content reached by
// different links is fetched once.
//
// Deliberately conservative: it does NOT strip trailing slashes on non-root
// paths, because /services and /services/ can genuinely differ, and it does not
// touch case in the path, because paths are case-sensitive on most servers. The
// things it normalises are the ones that are safe: scheme case, host case,
// default ports, fragments, tracking parameters and parameter order.
func CanonicalURL(u *url.URL) string {
	c := *u
	c.Scheme = strings.ToLower(c.Scheme)
	c.Host = strings.ToLower(c.Host)
	if (c.Scheme == "http" && c.Port() == "80") || (c.Scheme == "https" && c.Port() == "443") {
		c.Host = c.Hostname()
	}
	c.Fragment = ""
	c.RawFragment = ""
	if c.Path == "" {
		c.Path = "/"
	}

	q := c.Query()
	for key := range q {
		if trackingParams[strings.ToLower(key)] {
			q.Del(key)
		}
	}
	if len(q) == 0 {
		c.RawQuery = ""
	} else {
		// url.Values.Encode sorts keys, so ?b=2&a=1 and ?a=1&b=2 agree.
		c.RawQuery = q.Encode()
	}
	return c.String()
}

func attr(n *html.Node, name string) string {
	for _, a := range n.Attr {
		if strings.EqualFold(a.Key, name) {
			return a.Val
		}
	}
	return ""
}

func hasAttr(n *html.Node, name string) bool {
	for _, a := range n.Attr {
		if strings.EqualFold(a.Key, name) {
			return true
		}
	}
	return false
}

func isHidden(n *html.Node) bool {
	if hasAttr(n, "hidden") || strings.EqualFold(strings.TrimSpace(attr(n, "aria-hidden")), "true") {
		return true
	}
	// Inline hiding is common in page builders. It is also an easy place to put
	// text a reviewer cannot see but a downstream model can, so treat it as an
	// instruction-injection boundary rather than cosmetic CSS.
	style := strings.ToLower(attr(n, "style"))
	style = strings.ReplaceAll(style, " ", "")
	return strings.Contains(style, "display:none") || strings.Contains(style, "visibility:hidden")
}

func isChrome(n *html.Node) bool {
	if isHidden(n) {
		return true
	}
	if strings.EqualFold(attr(n, "role"), "navigation") {
		return true
	}
	haystack := strings.ToLower(attr(n, "class") + " " + attr(n, "id"))
	if haystack == " " {
		return false
	}
	for _, hint := range chromeHints {
		if strings.Contains(haystack, hint) {
			return true
		}
	}
	return false
}

// blockTags force a line break, so headings and list items do not run together
// into one unreadable paragraph. A model reading "ServicesPricingContact" has
// lost the structure that told it those were separate things.
var blockTags = map[string]bool{
	"p": true, "div": true, "section": true, "article": true, "br": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"li": true, "tr": true, "td": true, "th": true, "dt": true, "dd": true,
	"blockquote": true, "pre": true, "address": true, "figcaption": true,
	"main": true, "header": true, "aside": true, "table": true, "ul": true, "ol": true,
}

// Clean parses HTML and returns the title, readable text, and same-site links.
//
// base is the URL the document was fetched from, used to resolve relative links
// and to decide which links are same-site.
func Clean(htmlBytes []byte, base *url.URL) (Page, error) {
	utf8HTML := htmlBytes
	if !utf8.Valid(htmlBytes) {
		decoded, err := charset.NewReader(bytes.NewReader(htmlBytes), "")
		if err != nil {
			return Page{}, err
		}
		utf8HTML, err = io.ReadAll(decoded)
		if err != nil {
			return Page{}, err
		}
	}
	doc, err := html.Parse(bytes.NewReader(utf8HTML))
	if err != nil {
		return Page{}, err
	}

	var title string
	var sb strings.Builder
	seen := map[string]int{}
	var links []Link
	javascriptSeen := map[string]bool{}
	var javascriptLinks []string
	scriptSeen := map[string]bool{}
	var scripts []string
	addLink := func(raw, source string, words ...string) {
		candidate, ok := resolveWebURL(raw, base)
		if !ok || !InBoundary(candidate, Boundary(base.Hostname())) {
			return
		}
		key := CanonicalURL(candidate)
		if isJavaScriptAsset(key) {
			if !scriptSeen[key] {
				scriptSeen[key] = true
				scripts = append(scripts, key)
			}
			return
		}
		text := ""
		if len(words) > 0 {
			text = words[0]
		}
		if i, ok := seen[key]; !ok {
			seen[key] = len(links)
			links = append(links, Link{URL: key, Text: text})
		} else if links[i].Text == "" && text != "" {
			links[i].Text = text
		}
		if source == "javascript" && !javascriptSeen[key] {
			javascriptSeen[key] = true
			javascriptLinks = append(javascriptLinks, key)
		}
	}
	// Link discovery is deliberately separate from text extraction. Navigation
	// and footer prose are boilerplate, but their anchors are often the only path
	// to services, prices and contact details on a small-business site.
	var collectLinks func(n *html.Node)
	collectLinks = func(n *html.Node) {
		if n.Type == html.ElementNode {
			tag := strings.ToLower(n.Data)
			if isHidden(n) || tag == "style" || tag == "noscript" || tag == "svg" ||
				tag == "canvas" || tag == "template" {
				return
			}
			switch tag {
			case "a", "area":
				addLink(attr(n, "href"), "html", linkWords(n))
			case "iframe":
				// A same-site embedded page is still customer content. We fetch it as
				// an ordinary bounded page rather than copying iframe markup.
				addLink(attr(n, "src"), "html")
			case "form":
				// Discover only GET destinations. The crawler never submits a form.
				if method := strings.ToLower(strings.TrimSpace(attr(n, "method"))); method == "" || method == "get" {
					addLink(attr(n, "action"), "html")
				}
			case "script":
				if src := attr(n, "src"); src != "" {
					addLink(src, "javascript")
				} else {
					for _, candidate := range DiscoverJavaScriptURLs([]byte(nodeText(n)), base) {
						addLink(candidate, "javascript")
					}
				}
			case "link":
				rel := strings.ToLower(attr(n, "rel"))
				if strings.Contains(rel, "modulepreload") {
					addLink(attr(n, "href"), "javascript")
				} else if strings.Contains(rel, "alternate") || strings.Contains(rel, "canonical") || strings.Contains(rel, "next") || strings.Contains(rel, "prev") {
					addLink(attr(n, "href"), "html")
				}
			case "meta":
				if strings.EqualFold(strings.TrimSpace(attr(n, "http-equiv")), "refresh") {
					if target := metaRefreshURL(attr(n, "content")); target != "" {
						addLink(target, "html")
					}
				}
			}

			// Common no-framework and framework navigation hooks. Their values are
			// treated as URL candidates, never as executable code.
			for _, name := range []string{"data-href", "data-url", "data-link", "data-route", "routerlink", "to"} {
				addLink(attr(n, name), "javascript")
			}
			for _, name := range []string{"onclick", "onmousedown", "onkeydown"} {
				if handler := attr(n, name); handler != "" {
					for _, candidate := range DiscoverJavaScriptURLs([]byte(handler), base) {
						addLink(candidate, "javascript")
					}
				}
			}
		}
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			collectLinks(child)
		}
	}
	collectLinks(doc)

	var walk func(n *html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			tag := strings.ToLower(n.Data)
			if skipTags[tag] || isChrome(n) {
				return
			}
			if tag == "title" && title == "" {
				if n.FirstChild != nil {
					title = strings.TrimSpace(n.FirstChild.Data)
				}
				return
			}
			// Alt text is often the only place a logo's business name appears.
			if tag == "img" {
				if alt := strings.TrimSpace(attr(n, "alt")); alt != "" {
					sb.WriteString(alt)
					sb.WriteString("\n")
				}
				return
			}
			if blockTags[tag] {
				sb.WriteString("\n")
			}
		}
		if n.Type == html.TextNode {
			if text := strings.TrimSpace(n.Data); text != "" {
				sb.WriteString(text)
				sb.WriteString(" ")
			}
		}
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			walk(child)
		}
		if n.Type == html.ElementNode && blockTags[strings.ToLower(n.Data)] {
			sb.WriteString("\n")
		}
	}
	walk(doc)

	text := normaliseWhitespace(sb.String())
	sort.Slice(links, func(i, j int) bool { return links[i].URL < links[j].URL })
	sort.Strings(javascriptLinks)
	sort.Strings(scripts)
	sum := sha256.Sum256([]byte(text))
	return Page{
		Title: title, Text: text, Links: links, JavaScriptLinks: javascriptLinks,
		Scripts: scripts, Hash: hex.EncodeToString(sum[:]),
	}, nil
}

func nodeText(n *html.Node) string {
	var b strings.Builder
	var walk func(*html.Node)
	walk = func(current *html.Node) {
		if current.Type == html.TextNode {
			b.WriteString(current.Data)
		}
		for child := current.FirstChild; child != nil; child = child.NextSibling {
			walk(child)
		}
	}
	walk(n)
	return b.String()
}

func metaRefreshURL(content string) string {
	for _, part := range strings.Split(content, ";") {
		key, value, ok := strings.Cut(part, "=")
		if ok && strings.EqualFold(strings.TrimSpace(key), "url") {
			return strings.Trim(strings.TrimSpace(value), "\"'")
		}
	}
	return ""
}

func resolveWebURL(raw string, base *url.URL) (*url.URL, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 2048 {
		return nil, false
	}
	ref, err := url.Parse(raw)
	if err != nil {
		return nil, false
	}
	abs := base.ResolveReference(ref)
	if abs.Scheme != "http" && abs.Scheme != "https" {
		return nil, false
	}
	return abs, true
}

func isJavaScriptAsset(raw string) bool {
	u, err := url.Parse(raw)
	if err != nil {
		return false
	}
	path := strings.ToLower(u.EscapedPath())
	return strings.HasSuffix(path, ".js") || strings.HasSuffix(path, ".mjs") || strings.HasSuffix(path, ".cjs")
}

// DiscoverJavaScriptURLs returns bounded same-site URL literals from JavaScript.
// It does not execute code and it does not return script text. The purpose is
// narrow but important: modern sites routinely create navigation with
// setAttribute(), router.push(), location.href, or a route table, making a real
// public page invisible to an HTML-only crawler.
func DiscoverJavaScriptURLs(source []byte, base *url.URL) []string {
	const maxCandidates = 256
	seen := map[string]bool{}
	out := make([]string, 0)
	for _, literal := range javascriptStringLiterals(source) {
		if len(out) >= maxCandidates {
			break
		}
		literal = strings.TrimSpace(strings.ReplaceAll(literal, `\/`, "/"))
		if !looksLikeWebReference(literal) {
			continue
		}
		candidate, ok := resolveWebURL(literal, base)
		if !ok || !InBoundary(candidate, Boundary(base.Hostname())) {
			continue
		}
		key := CanonicalURL(candidate)
		if !seen[key] {
			seen[key] = true
			out = append(out, key)
		}
	}
	sort.Strings(out)
	return out
}

func looksLikeWebReference(value string) bool {
	if value == "" || len(value) > 2048 || strings.ContainsAny(value, "\r\n\t <>{}") {
		return false
	}
	lower := strings.ToLower(value)
	for _, prefix := range []string{"mailto:", "tel:", "javascript:", "data:", "blob:"} {
		if strings.HasPrefix(lower, prefix) {
			return false
		}
	}
	return strings.HasPrefix(value, "/") || strings.HasPrefix(value, "./") ||
		strings.HasPrefix(value, "../") || strings.HasPrefix(lower, "http://") ||
		strings.HasPrefix(lower, "https://")
}

// javascriptStringLiterals is a deliberately small lexer, not a JavaScript
// parser. URLs used for navigation are strings; comments and identifiers are
// irrelevant. Escape handling covers the forms emitted by bundlers while
// rejecting dynamic template strings whose final URL cannot be known safely.
func javascriptStringLiterals(source []byte) []string {
	const maxLiteralBytes = 4096
	out := make([]string, 0)
	for i := 0; i < len(source); i++ {
		if source[i] == '/' && i+1 < len(source) {
			switch source[i+1] {
			case '/':
				i += 2
				for i < len(source) && source[i] != '\n' && source[i] != '\r' {
					i++
				}
				continue
			case '*':
				i += 2
				for i+1 < len(source) && (source[i] != '*' || source[i+1] != '/') {
					i++
				}
				i++
				continue
			}
		}
		quote := source[i]
		if quote != '\'' && quote != '"' && quote != '`' {
			continue
		}
		var b strings.Builder
		dynamic := false
		closed := false
		for i++; i < len(source); i++ {
			c := source[i]
			if c == quote {
				closed = true
				break
			}
			if quote == '`' && c == '$' && i+1 < len(source) && source[i+1] == '{' {
				dynamic = true
			}
			if c == '\\' && i+1 < len(source) {
				i++
				switch source[i] {
				case 'n', 'r', 't':
					b.WriteByte(' ')
				default:
					b.WriteByte(source[i])
				}
			} else {
				b.WriteByte(c)
			}
			if b.Len() > maxLiteralBytes {
				dynamic = true
			}
		}
		if closed && !dynamic {
			out = append(out, b.String())
		}
	}
	return out
}

// normaliseWhitespace collapses runs of spaces and blank lines, and strips the
// control and zero-width characters that would otherwise travel all the way into
// a prompt - and, worse, hide text from the human reviewing it.
func normaliseWhitespace(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case r == '\n' || r == '\t' || r == ' ':
			b.WriteRune(r)
		case r < 0x20 || (r >= 0x7f && r <= 0x9f):
			b.WriteRune(' ')
		case r >= 0x200b && r <= 0x200f, r >= 0x202a && r <= 0x202e,
			r >= 0x2060 && r <= 0x2064, r == 0xfeff:
			// dropped
		default:
			b.WriteRune(r)
		}
	}

	lines := strings.Split(b.String(), "\n")
	out := make([]string, 0, len(lines))
	for _, line := range lines {
		line = strings.Join(strings.Fields(line), " ")
		if line == "" {
			if len(out) > 0 && out[len(out)-1] == "" {
				continue
			}
		}
		out = append(out, line)
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}

// linkWords returns the words a person sees on a link, or its label when it has
// none (an icon link), kept short.
func linkWords(n *html.Node) string {
	words := strings.Join(strings.Fields(nodeText(n)), " ")
	if words == "" {
		words = strings.TrimSpace(attr(n, "aria-label"))
	}
	if words == "" {
		words = strings.TrimSpace(attr(n, "title"))
	}
	if r := []rune(words); len(r) > 200 {
		words = string(r[:200])
	}
	return words
}
