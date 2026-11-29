// Package read is the reader's one job: given a public address, return the
// page's readable text and its links, as fast as possible. Plain HTML first; a
// browser only when the page comes back nearly empty; the site's sitemap only
// when a home page shows no policy links.
package read

import (
	"context"
	"encoding/xml"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/localrun-ai/askjuni/reader/internal/extract"
	"github.com/localrun-ai/askjuni/reader/internal/render"
	"github.com/localrun-ai/askjuni/reader/internal/ssrf"
)

// ThinText is the length below which a page is treated as a JavaScript shell and rendered.
const ThinText = 800

type Fetcher interface {
	FetchAsLimit(ctx context.Context, raw string, allowed []string, maxBodyBytes int64) (ssrf.Document, error)
}

type Renderer interface {
	Render(ctx context.Context, rawURL string) (render.Page, error)
}

type Reader struct {
	Fetch  Fetcher
	Render Renderer // nil: pages are read as plain HTML only
}

type Options struct {
	// Discover adds policy-looking addresses from the site's sitemap when the page itself links to none.
	Discover bool
}

type Result struct {
	OK       bool           `json:"ok"`
	URL      string         `json:"url"`
	FinalURL string         `json:"finalUrl,omitempty"`
	Title    string         `json:"title,omitempty"`
	Text     string         `json:"text,omitempty"`
	Links    []extract.Link `json:"links,omitempty"`
	Rendered bool           `json:"rendered,omitempty"`
	// FromSitemap counts links that came from the sitemap rather than the page.
	FromSitemap int    `json:"fromSitemap,omitempty"`
	Reason      string `json:"reason,omitempty"`
	Millis      int64  `json:"ms"`
}

var pageTypes = []string{"text/html", "application/xhtml+xml", "text/plain"}

const maxPageBytes = 2 << 20

// PolicyWords marks addresses that are likely privacy, cookie, terms or data pages, in the languages AskJuni
// speaks. The backend makes the final choice; this only keeps sitemap results short.
var PolicyWords = regexp.MustCompile(`(?i)(privacy|privacid|privatsph|cookie|terms|legal|polic|data-?protection|datenschutz|gdpr|ccpa|sub-?processor|retention|confidentialit|mentions-legales|impressum|aviso|nutzungsbedingungen|condiciones|conditions|termos|%E9%9A%90%E7%A7%81|%E3%83%97%E3%83%A9%E3%82%A4%E3%83%90%E3%82%B7%E3%83%BC)`)

func (r *Reader) Read(ctx context.Context, raw string, opts Options) Result {
	started := time.Now()
	res := r.read(ctx, raw, opts)
	res.URL = raw
	res.Millis = time.Since(started).Milliseconds()
	return res
}

func (r *Reader) read(ctx context.Context, raw string, opts Options) Result {
	doc, err := r.Fetch.FetchAsLimit(ctx, raw, pageTypes, maxPageBytes)
	if err != nil {
		return Result{Reason: err.Error()}
	}
	if doc.StatusCode < 200 || doc.StatusCode > 299 {
		return Result{Reason: fmt.Sprintf("HTTP %d", doc.StatusCode)}
	}
	res := Result{OK: true, FinalURL: doc.URL.String()}
	if doc.ContentType == "text/plain" {
		res.Text = strings.ToValidUTF8(string(doc.Body), "")
	} else {
		page, err := extract.Clean(doc.Body, doc.URL)
		if err != nil {
			return Result{Reason: "unreadable_html"}
		}
		res.Title, res.Text, res.Links = page.Title, page.Text, page.Links
	}

	if r.Render != nil && utf8.RuneCountInString(strings.TrimSpace(res.Text)) < ThinText && doc.ContentType != "text/plain" {
		if page, err := r.Render.Render(ctx, doc.URL.String()); err == nil {
			if final, err := ssrf.Normalize(page.URL); err == nil {
				if clean, err := extract.Clean([]byte(page.HTML), final); err == nil && len(clean.Text) > len(res.Text) {
					res.Text, res.Rendered, res.FinalURL = clean.Text, true, final.String()
					if clean.Title != "" {
						res.Title = clean.Title
					}
					res.Links = mergeLinks(res.Links, clean.Links)
				}
			}
		}
	}

	if opts.Discover && !anyPolicyLink(res.Links) {
		found := r.sitemapPolicyLinks(ctx, doc.URL)
		res.FromSitemap = len(found)
		res.Links = mergeLinks(res.Links, found)
	}
	return res
}

func anyPolicyLink(links []extract.Link) bool {
	for _, l := range links {
		if PolicyWords.MatchString(l.URL) || PolicyWords.MatchString(l.Text) {
			return true
		}
	}
	return false
}

// mergeLinks keeps every address once, preferring the version that has visible words.
func mergeLinks(a, b []extract.Link) []extract.Link {
	index := map[string]int{}
	out := make([]extract.Link, 0, len(a)+len(b))
	for _, l := range append(append([]extract.Link{}, a...), b...) {
		if i, ok := index[l.URL]; ok {
			if out[i].Text == "" {
				out[i].Text = l.Text
			}
			continue
		}
		index[l.URL] = len(out)
		out = append(out, l)
	}
	return out
}

const (
	maxSitemapBytes    = 1 << 20
	maxChildSitemaps   = 4
	maxSitemapPolicies = 30
)

// sitemapPolicyLinks reads robots.txt for sitemap addresses (or tries /sitemap.xml), then returns the
// policy-looking pages listed there, on the same site only.
func (r *Reader) sitemapPolicyLinks(ctx context.Context, page *url.URL) []extract.Link {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	origin := &url.URL{Scheme: page.Scheme, Host: page.Host, Path: "/"}
	boundary := extract.Boundary(page.Hostname())
	var sitemaps []string
	if robots, err := r.Fetch.FetchAsLimit(ctx, origin.ResolveReference(&url.URL{Path: "/robots.txt"}).String(), []string{"text/plain"}, 256<<10); err == nil && robots.StatusCode == 200 {
		for _, line := range strings.Split(string(robots.Body), "\n") {
			if k, v, ok := strings.Cut(strings.TrimSpace(line), ":"); ok && strings.EqualFold(strings.TrimSpace(k), "sitemap") {
				sitemaps = append(sitemaps, strings.TrimSpace(v))
			}
		}
	}
	if len(sitemaps) == 0 {
		sitemaps = []string{origin.ResolveReference(&url.URL{Path: "/sitemap.xml"}).String()}
	}

	var out []extract.Link
	seen := map[string]bool{}
	add := func(loc string) {
		u, err := url.Parse(strings.TrimSpace(loc))
		if err != nil || !extract.InBoundary(u, boundary) || !PolicyWords.MatchString(u.EscapedPath()) || len(out) >= maxSitemapPolicies {
			return
		}
		key := extract.CanonicalURL(u)
		if !seen[key] {
			seen[key] = true
			out = append(out, extract.Link{URL: key})
		}
	}
	children := 0
	for i := 0; i < len(sitemaps) && i < 8; i++ {
		pages, nested := r.readSitemap(ctx, sitemaps[i])
		for _, p := range pages {
			add(p)
		}
		// A sitemap index lists more sitemaps. Read a few, preferring ones named like pages or legal content.
		for _, n := range preferPageSitemaps(nested) {
			if children >= maxChildSitemaps {
				break
			}
			children++
			more, _ := r.readSitemap(ctx, n)
			for _, p := range more {
				add(p)
			}
		}
	}
	return out
}

func (r *Reader) readSitemap(ctx context.Context, raw string) (pages, nested []string) {
	doc, err := r.Fetch.FetchAsLimit(ctx, raw, []string{"application/xml", "text/xml", "text/plain"}, maxSitemapBytes)
	if err != nil || doc.StatusCode != 200 {
		return nil, nil
	}
	var set struct {
		URLs []struct {
			Loc string `xml:"loc"`
		} `xml:"url"`
		Sitemaps []struct {
			Loc string `xml:"loc"`
		} `xml:"sitemap"`
	}
	if xml.Unmarshal(doc.Body, &set) != nil {
		return nil, nil
	}
	for _, u := range set.URLs {
		pages = append(pages, u.Loc)
	}
	for _, s := range set.Sitemaps {
		nested = append(nested, s.Loc)
	}
	return pages, nested
}

func preferPageSitemaps(list []string) []string {
	var first, rest []string
	for _, s := range list {
		l := strings.ToLower(s)
		if strings.Contains(l, "page") || strings.Contains(l, "legal") || PolicyWords.MatchString(l) {
			first = append(first, s)
		} else if !strings.Contains(l, "post") && !strings.Contains(l, "product") && !strings.Contains(l, "blog") && !strings.Contains(l, "news") {
			rest = append(rest, s)
		}
	}
	return append(first, rest...)
}
