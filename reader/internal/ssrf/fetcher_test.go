package ssrf

import (
	"context"
	"net"
	"net/netip"
	"strings"
	"testing"
	"time"
)

type fixedResolver []net.IPAddr

func (r fixedResolver) LookupIPAddr(context.Context, string) ([]net.IPAddr, error) { return r, nil }

func TestNormalizeRejectsUnsafeURLs(t *testing.T) {
	for _, raw := range []string{"file:///etc/passwd", "ftp://example.com", "http://127.0.0.1/", "http://user:pass@example.com/", "http://example.com:8080/", "http://[::1]/", "http://192.0.2.1/"} {
		if _, err := Normalize(raw); err == nil {
			t.Errorf("%s was accepted", raw)
		}
	}
	u, err := Normalize("https://例え.テスト")
	if err != nil || u.Host == "例え.テスト" {
		t.Fatalf("IDNA normalization failed: %v %v", u, err)
	}
}

func TestDialRejectsEveryBlockedResolvedAddress(t *testing.T) {
	// Asserts the SPECIFIC blocked_address error, not merely that Fetch failed.
	// The previous version accepted any error, which made it vacuous: dialing
	// 100.64.0.1 fails on its own, so the test passed while blocked() was in
	// fact returning false for it. A policy block and an unreachable host must
	// not be indistinguishable here.
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "169.254.169.254", "100.64.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1", "2001:db8::1", "fc00::1"} {
		f := NewFetcher(Config{ConnectTimeout: time.Millisecond * 50, TotalTimeout: time.Second, Resolver: fixedResolver{{IP: net.ParseIP(ip)}}})
		_, err := f.Fetch(context.Background(), "http://public.example/")
		if err == nil {
			t.Errorf("%s was not rejected at all", ip)
			continue
		}
		if !strings.Contains(err.Error(), "blocked_address") {
			t.Errorf("%s was rejected for the wrong reason (%v) - it must be refused by policy, not by the network", ip, err)
		}
	}
}

// net.ParseIP returns the 16-byte IPv4-mapped form for a dotted quad, and an
// AAAA record can supply one directly, so both representations of the same
// address must reach the same verdict.
func TestBlockedTreatsIPv4MappedAddressesAsTheirIPv4Form(t *testing.T) {
	for _, ip := range []string{"127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "192.0.0.1", "192.0.2.1", "198.51.100.1", "203.0.113.1"} {
		four, ok := netip.AddrFromSlice(net.ParseIP(ip).To4())
		if !ok {
			t.Fatalf("%s: could not build 4-byte form", ip)
		}
		mapped, ok := netip.AddrFromSlice(net.ParseIP(ip).To16())
		if !ok {
			t.Fatalf("%s: could not build 4-in-6 form", ip)
		}
		if !blocked(four) {
			t.Errorf("%s (4-byte) should be blocked", ip)
		}
		if !blocked(mapped) {
			t.Errorf("%s (%s, IPv4-mapped) should be blocked - Prefix.Contains does not match across families, so this needs Unmap", ip, mapped)
		}
	}
}

func TestBlockedStillAllowsOrdinaryPublicAddresses(t *testing.T) {
	// The guard above must not become "block everything", which would pass the
	// other tests while making the service useless.
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "104.20.23.154", "2606:4700::1111"} {
		addr := netip.MustParseAddr(ip)
		if blocked(addr) {
			t.Errorf("%s is a public address and must be allowed", ip)
		}
		if blocked(netip.AddrFrom16(addr.As16())) && addr.Is4() {
			t.Errorf("%s must also be allowed in its IPv4-mapped form", ip)
		}
	}
}

func TestCrawlBoundaryRejectsSiblingHosts(t *testing.T) {
	t.Parallel()
	boundary := "shop.example.dev"
	for _, allowed := range []string{"shop.example.dev", "www.shop.example.dev", "WWW.SHOP.EXAMPLE.DEV."} {
		if !hostInBoundary(allowed, boundary) {
			t.Errorf("%q should be inside %q", allowed, boundary)
		}
	}
	for _, blocked := range []string{"other.example.dev", "notshop.example.dev", "shop.example.dev.evil.test", "example.dev"} {
		if hostInBoundary(blocked, boundary) {
			t.Errorf("%q crossed boundary %q", blocked, boundary)
		}
	}
}

func TestReadLimitedReturnsBoundedPrefix(t *testing.T) {
	t.Parallel()
	body, truncated, err := readLimited(strings.NewReader("wix-marker-after-prefix"), 10)
	if err != nil {
		t.Fatal(err)
	}
	if string(body) != "wix-marker" || !truncated {
		t.Fatalf("got body %q, truncated %t", body, truncated)
	}

	body, truncated, err = readLimited(strings.NewReader("short"), 10)
	if err != nil {
		t.Fatal(err)
	}
	if string(body) != "short" || truncated {
		t.Fatalf("got body %q, truncated %t", body, truncated)
	}
}

func FuzzNormalize(f *testing.F) {
	for _, seed := range []string{"https://example.com/", "http://localhost:8080", "https://例え.テスト/path?q=x"} {
		f.Add(seed)
	}
	f.Fuzz(func(t *testing.T, raw string) {
		u, err := Normalize(raw)
		if err == nil && u != nil {
			if u.User != nil || u.Scheme != "http" && u.Scheme != "https" {
				t.Fatalf("unsafe URL: %q", u)
			}
		}
	})
}
