package read

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"testing"

	"github.com/localrun-ai/askjuni/reader/internal/render"
	"github.com/localrun-ai/askjuni/reader/internal/ssrf"
)

// fakeFetcher serves fixed responses by address and records what was asked.
type fakeFetcher struct {
	pages map[string]ssrf.Document
	asked []string
}

func (f *fakeFetcher) FetchAsLimit(_ context.Context, raw string, _ []string, _ int64) (ssrf.Document, error) {
	f.asked = append(f.asked, raw)
	d, ok := f.pages[raw]
	if !ok {
		u, _ := url.Parse(raw)
		return ssrf.Document{URL: u, StatusCode: 404}, nil
	}
	return d, nil
}

func html(raw, body string) ssrf.Document {
	u, _ := url.Parse(raw)
	return ssrf.Document{URL: u, StatusCode: 200, ContentType: "text/html", Body: []byte(body)}
}

type fakeRenderer struct {
	page  render.Page
	err   error
	calls int
}

func (r *fakeRenderer) Render(context.Context, string) (render.Page, error) {
	r.calls++
	return r.page, r.err
}

var long = strings.Repeat("We collect your email address and keep it for two years. ", 30)

func TestAPageWithTextIsNotRendered(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{"https://a.example/privacy": html("https://a.example/privacy", "<p>"+long+"</p>")}}
	r := &fakeRenderer{}
	res := (&Reader{Fetch: f, Render: r}).Read(context.Background(), "https://a.example/privacy", Options{})
	if !res.OK || res.Rendered || r.calls != 0 || !strings.Contains(res.Text, "two years") {
		t.Fatalf("got %+v, renders %d", res, r.calls)
	}
}

func TestAJavaScriptShellIsRenderedAndKeepsBothSetsOfLinks(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{"https://js.example/": html("https://js.example/", `<div id="app">Loading</div><a href="/about">About</a>`)}}
	r := &fakeRenderer{page: render.Page{URL: "https://js.example/", HTML: `<main><p>` + long + `</p><footer><a href="/legal/privacy">Privacy</a></footer></main>`}}
	res := (&Reader{Fetch: f, Render: r}).Read(context.Background(), "https://js.example/", Options{})
	if !res.OK || !res.Rendered || r.calls != 1 || !strings.Contains(res.Text, "two years") {
		t.Fatalf("got %+v", res)
	}
	urls := strings.Join(linkURLs(res), " ")
	if !strings.Contains(urls, "https://js.example/about") || !strings.Contains(urls, "https://js.example/legal/privacy") {
		t.Fatalf("links lost: %s", urls)
	}
}

func TestAFailedRenderKeepsThePlainText(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{"https://js.example/": html("https://js.example/", `<p>Loading</p>`)}}
	res := (&Reader{Fetch: f, Render: &fakeRenderer{err: errors.New("timeout")}}).Read(context.Background(), "https://js.example/", Options{})
	if !res.OK || res.Rendered || res.Text != "Loading" {
		t.Fatalf("got %+v", res)
	}
}

func TestARenderThatEndsOffTheInternetIsIgnored(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{"https://js.example/": html("https://js.example/", `<p>Loading</p>`)}}
	r := &fakeRenderer{page: render.Page{URL: "http://127.0.0.1/", HTML: "<p>" + long + "</p>"}}
	res := (&Reader{Fetch: f, Render: r}).Read(context.Background(), "https://js.example/", Options{})
	if res.Rendered {
		t.Fatalf("a render that ended on a private address was used: %+v", res)
	}
}

func TestRefusedPagesAreReportedAndNeverRendered(t *testing.T) {
	r := &fakeRenderer{}
	res := (&Reader{Fetch: &fakeFetcher{}, Render: r}).Read(context.Background(), "https://a.example/missing", Options{})
	if res.OK || res.Reason != "HTTP 404" || r.calls != 0 {
		t.Fatalf("got %+v, renders %d", res, r.calls)
	}
}

func TestTheSitemapFillsInWhenAHomePageHasNoPolicyLinks(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{
		"https://shop.example/":           html("https://shop.example/", "<p>"+long+"</p><a href='/shop'>Shop</a>"),
		"https://shop.example/robots.txt": {URL: mustParse("https://shop.example/robots.txt"), StatusCode: 200, ContentType: "text/plain", Body: []byte("User-agent: *\nSitemap: https://shop.example/sitemap_index.xml\n")},
		"https://shop.example/sitemap_index.xml": {URL: mustParse("https://shop.example/sitemap_index.xml"), StatusCode: 200, ContentType: "application/xml", Body: []byte(
			`<sitemapindex><sitemap><loc>https://shop.example/post-sitemap.xml</loc></sitemap><sitemap><loc>https://shop.example/page-sitemap.xml</loc></sitemap></sitemapindex>`)},
		"https://shop.example/page-sitemap.xml": {URL: mustParse("https://shop.example/page-sitemap.xml"), StatusCode: 200, ContentType: "application/xml", Body: []byte(
			`<urlset><url><loc>https://shop.example/about</loc></url><url><loc>https://shop.example/privacy-policy/</loc></url><url><loc>https://shop.example/cookie-policy</loc></url><url><loc>https://evil.example/privacy</loc></url></urlset>`)},
	}}
	res := (&Reader{Fetch: f}).Read(context.Background(), "https://shop.example/", Options{Discover: true})
	urls := strings.Join(linkURLs(res), " ")
	if res.FromSitemap != 2 || !strings.Contains(urls, "https://shop.example/privacy-policy/") || !strings.Contains(urls, "https://shop.example/cookie-policy") || strings.Contains(urls, "evil.example") {
		t.Fatalf("sitemap discovery: %d from sitemap, links %s", res.FromSitemap, urls)
	}
	for _, a := range f.asked {
		if strings.Contains(a, "post-sitemap") {
			t.Fatalf("read a blog post sitemap: %v", f.asked)
		}
	}
}

func TestTheSitemapIsNotReadWhenThePageAlreadyLinksItsPolicies(t *testing.T) {
	f := &fakeFetcher{pages: map[string]ssrf.Document{"https://a.example/": html("https://a.example/", "<p>"+long+"</p><a href='/x'>Privacy notice</a>")}}
	(&Reader{Fetch: f}).Read(context.Background(), "https://a.example/", Options{Discover: true})
	if len(f.asked) != 1 {
		t.Fatalf("asked for more than the page: %v", f.asked)
	}
}

func linkURLs(r Result) []string {
	out := []string{}
	for _, l := range r.Links {
		out = append(out, l.URL)
	}
	return out
}

func mustParse(raw string) *url.URL {
	u, _ := url.Parse(raw)
	return u
}
