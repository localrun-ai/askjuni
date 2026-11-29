package render

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/chromedp/cdproto/network"
)

func TestRequestRulesKeepScriptsAndDropHeavyFiles(t *testing.T) {
	cases := []struct {
		method, url string
		kind        network.ResourceType
		want        bool
	}{
		{"GET", "https://a.example/app.js", network.ResourceTypeScript, true},
		{"POST", "https://api.example/graphql", network.ResourceTypeFetch, true},
		{"GET", "https://a.example/logo.png", network.ResourceTypeImage, false},
		{"GET", "https://a.example/font.woff2", network.ResourceTypeFont, false},
		{"GET", "https://a.example/video.mp4", network.ResourceTypeMedia, false},
		{"POST", "https://a.example/beacon", network.ResourceTypePing, false},
		{"DELETE", "https://a.example/thing", network.ResourceTypeFetch, false},
		{"GET", "file:///etc/passwd", network.ResourceTypeDocument, false},
		{"GET", "data:text/plain,hi", network.ResourceTypeOther, true},
	}
	for _, c := range cases {
		if got := RequestAllowed(c.method, c.url, c.kind); got != c.want {
			t.Errorf("%s %s (%s): got %v, want %v", c.method, c.url, c.kind, got, c.want)
		}
	}
}

// TestRenderARealPage needs a browser and the internet: READER_TEST_CHROME=/path/to/chrome go test ./internal/render
func TestRenderARealPage(t *testing.T) {
	chrome := os.Getenv("READER_TEST_CHROME")
	if chrome == "" {
		t.Skip("set READER_TEST_CHROME to run")
	}
	b, err := New(Config{ChromePath: chrome})
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	for i := 0; i < 2; i++ { // the second page shows the warm-browser speed
		started := time.Now()
		page, err := b.Render(context.Background(), "https://example.com/")
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(page.HTML, "Example Domain") {
			t.Fatalf("unexpected page: %q", page.HTML[:min(200, len(page.HTML))])
		}
		t.Logf("render %d took %v", i+1, time.Since(started))
	}
}
