// Command reader is AskJuni's page reader: a small loopback service that the
// backend asks for the text and links of public pages.
//
//	POST /v1/read   {"url": "...", "discover": true}  ->  read.Result as JSON
//	GET  /healthz
//
// Settings (environment, or KEY=VALUE lines in the file given with -env-file):
//
//	ASKJUNI_READER_TOKEN   required; the backend sends it as a bearer token
//	ASKJUNI_READER_LISTEN  default 127.0.0.1:8791
//	ASKJUNI_READER_CHROME  path to a Chrome or chrome-headless-shell binary; without it pages are read as plain HTML only
package main

import (
	"bufio"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"flag"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/localrun-ai/askjuni/reader/internal/read"
	"github.com/localrun-ai/askjuni/reader/internal/render"
	"github.com/localrun-ai/askjuni/reader/internal/ssrf"
)

func main() {
	envFile := flag.String("env-file", "", "read settings from this KEY=VALUE file (existing environment wins)")
	flag.Parse()
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if *envFile != "" {
		if err := loadEnvFile(*envFile); err != nil {
			log.Error("cannot read env file", "error", err)
			os.Exit(1)
		}
	}
	token := os.Getenv("ASKJUNI_READER_TOKEN")
	if len(token) < 16 {
		log.Error("ASKJUNI_READER_TOKEN must be set (16 characters or more)")
		os.Exit(1)
	}
	listen := envOr("ASKJUNI_READER_LISTEN", "127.0.0.1:8791")

	reader := &read.Reader{Fetch: ssrf.NewFetcher(ssrf.Config{
		TotalTimeout: 15 * time.Second, ConnectTimeout: 5 * time.Second, ResponseHeaderTimeout: 10 * time.Second,
		MaxBodyBytes: 2 << 20, MaxRedirects: 5,
		UserAgent: "AskJuniBot/0.1 (+https://askjuni.com; open source policy reader)",
	})}
	if chrome := os.Getenv("ASKJUNI_READER_CHROME"); chrome != "" {
		b, err := render.New(render.Config{ChromePath: chrome})
		if err != nil {
			log.Error("browser did not start; reading plain HTML only", "error", err)
		} else {
			reader.Render = b
			defer b.Close()
		}
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "render": reader.Render != nil})
	})
	mux.HandleFunc("POST /v1/read", func(w http.ResponseWriter, r *http.Request) {
		provided := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if subtle.ConstantTimeCompare([]byte(provided), []byte(token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorised"})
			return
		}
		var req struct {
			URL      string `json:"url"`
			Discover bool   `json:"discover"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 16<<10)).Decode(&req); err != nil || req.URL == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_request"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
		defer cancel()
		res := reader.Read(ctx, req.URL, read.Options{Discover: req.Discover})
		host := ""
		if u, err := url.Parse(req.URL); err == nil {
			host = u.Hostname()
		}
		// Logs name the site and the outcome, never page text.
		log.Info("read", "host", host, "ok", res.OK, "reason", res.Reason, "rendered", res.Rendered, "chars", len(res.Text), "links", len(res.Links), "sitemap", res.FromSitemap, "ms", res.Millis)
		writeJSON(w, http.StatusOK, res)
	})

	server := &http.Server{Addr: listen, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		stop := make(chan os.Signal, 1)
		signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
		<-stop
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()
	log.Info("reader listening", "addr", listen, "render", reader.Render != nil)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Error("server stopped", "error", err)
		os.Exit(1)
	}
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

// loadEnvFile reads KEY=VALUE lines (# comments, optional single or double quotes) without overriding
// variables that are already set. It lets the reader share backend/.env, so keys live in one file.
func loadEnvFile(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		key = strings.TrimSpace(strings.TrimPrefix(key, "export "))
		value = strings.TrimSpace(value)
		if len(value) >= 2 && (value[0] == '\'' && value[len(value)-1] == '\'' || value[0] == '"' && value[len(value)-1] == '"') {
			value = value[1 : len(value)-1]
		} else if i := strings.Index(value, " #"); i >= 0 {
			value = strings.TrimSpace(value[:i])
		}
		if _, set := os.LookupEnv(key); !set {
			_ = os.Setenv(key, value)
		}
	}
	return scanner.Err()
}
