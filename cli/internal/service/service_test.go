package service

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

var spec = pkgname.Spec{Ecosystem: pkgname.PyPI, Name: "Foo_Bar.baz"}

// sha256("pypi:foo-bar-baz"); see pkgname tests.
const fullHash = "d1e830501ea16826e144f213c7da5067c4725ed1e33bf22d0330a003c37ccfde"

func newServer(t *testing.T, handler func(t *testing.T, body map[string]any) (int, string)) (*Client, *int) {
	t.Helper()
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Method != http.MethodPost || r.URL.Path != "/rest/v1/rpc/lookup_verdicts_by_prefix" {
			t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("apikey") != "test-key" {
			t.Errorf("apikey header = %q", r.Header.Get("apikey"))
		}
		raw, _ := io.ReadAll(r.Body)
		var body map[string]any
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Fatalf("request body is not JSON: %s", raw)
		}
		status, resp := handler(t, body)
		w.WriteHeader(status)
		io.WriteString(w, resp)
	}))
	t.Cleanup(srv.Close)
	return &Client{BaseURL: srv.URL, APIKey: "test-key", HTTP: srv.Client()}, &calls
}

// The privacy property: only the ecosystem and a 5-character prefix leave the machine.
func TestLookupSendsOnlyPrefix(t *testing.T) {
	c, _ := newServer(t, func(t *testing.T, body map[string]any) (int, string) {
		if len(body) != 2 {
			t.Errorf("request has %d fields, want exactly 2: %v", len(body), body)
		}
		if body["p_ecosystem"] != "pypi" || body["p_prefix"] != fullHash[:PrefixLen] {
			t.Errorf("unexpected body %v", body)
		}
		for _, v := range body {
			s, _ := v.(string)
			if strings.Contains(strings.ToLower(s), "foo") || len(s) > PrefixLen {
				t.Errorf("request leaks more than the prefix: %v", body)
			}
		}
		return 200, `[]`
	})
	if _, found, err := c.Lookup(context.Background(), spec); err != nil || found {
		t.Fatalf("Lookup = found %v, err %v; want not found", found, err)
	}
}

func TestLookupPicksExactMatch(t *testing.T) {
	c, _ := newServer(t, func(t *testing.T, _ map[string]any) (int, string) {
		return 200, `[
		  {"name_sha256": "d1e83aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "level": "safe", "score": 1,
		   "reasons": [], "engine_version": "x", "signature": null, "verdict_at": "2026-12-01T00:00:00Z"},
		  {"name_sha256": "` + fullHash + `", "level": "block", "score": 91.5,
		   "reasons": [{"signal": "credential_access", "message": "Reads ~/.aws/credentials at install time.", "weight": 60}, "junk"],
		   "engine_version": "static-2026.12.27", "signature": null, "verdict_at": "2026-12-02T03:04:05Z"}
		]`
	})
	got, found, err := c.Lookup(context.Background(), spec)
	if err != nil || !found {
		t.Fatalf("Lookup = found %v, err %v", found, err)
	}
	if got.Level != verdict.LevelBlock || got.Score != 91.5 || got.EngineVersion != "static-2026.12.27" {
		t.Errorf("unexpected verdict %+v", got)
	}
	if len(got.Reasons) != 1 || got.Reasons[0].Signal != "credential_access" {
		t.Errorf("reasons = %+v, want the one well-formed reason", got.Reasons)
	}
}

func TestLookupPrefixCollisionIsNotAMatch(t *testing.T) {
	c, _ := newServer(t, func(t *testing.T, _ map[string]any) (int, string) {
		return 200, `[{"name_sha256": "d1e83bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "level": "block", "score": 99,
		              "reasons": [], "engine_version": "x", "signature": null, "verdict_at": "2026-12-01T00:00:00Z"}]`
	})
	if _, found, err := c.Lookup(context.Background(), spec); err != nil || found {
		t.Fatalf("another package's verdict was returned: found %v, err %v", found, err)
	}
}

func TestLookupErrorsAreUnavailable(t *testing.T) {
	for name, resp := range map[string]struct {
		status int
		body   string
	}{
		"server error":  {500, `{"message":"boom"}`},
		"bad json":      {200, `not json`},
		"unknown level": {200, `[{"name_sha256": "` + fullHash + `", "level": "evil", "score": 1, "reasons": [], "engine_version": "x", "verdict_at": "2026-12-01T00:00:00Z"}]`},
	} {
		t.Run(name, func(t *testing.T) {
			c, _ := newServer(t, func(t *testing.T, _ map[string]any) (int, string) { return resp.status, resp.body })
			if _, _, err := c.Lookup(context.Background(), spec); !errors.Is(err, ErrUnavailable) {
				t.Errorf("err = %v, want ErrUnavailable", err)
			}
		})
	}
}

func TestNewReadsEnvironment(t *testing.T) {
	t.Setenv("PHANTOMGATE_API_URL", "https://example.test/")
	t.Setenv("PHANTOMGATE_API_KEY", "k")
	c := New()
	if c.BaseURL != "https://example.test" || c.APIKey != "k" {
		t.Errorf("New() = %+v", c)
	}
}
