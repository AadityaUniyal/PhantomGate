package registry

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

func fastGetter(c *http.Client) *httpGetter {
	g := newGetter(c)
	g.backoff = time.Millisecond
	return g
}

func TestPyPILookup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/pypi/foo-bar/json":
			w.Write([]byte(`{
			  "info": {"name": "Foo_Bar", "version": "1.1.0", "summary": " A demo ",
			           "home_page": "", "project_urls": {"Source": "https://github.com/acme/foo-bar"}},
			  "releases": {
			    "1.0.0": [{"packagetype": "sdist", "upload_time_iso_8601": "2024-01-02T03:04:05.000000Z"}],
			    "1.1.0": [{"packagetype": "sdist", "upload_time_iso_8601": "2024-06-01T00:00:00.000000Z"}],
			    "0.9.0": [{"packagetype": "sdist", "upload_time_iso_8601": "2023-01-01T00:00:00.000000Z", "yanked": true}],
			    "0.0.1": []
			  },
			  "urls": [{"packagetype": "sdist", "upload_time_iso_8601": "2024-06-01T00:00:00.000000Z"}]
			}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	p := &PyPI{BaseURL: srv.URL, get: fastGetter(srv.Client())}

	md, err := p.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.PyPI, Name: "Foo.Bar"})
	if err != nil {
		t.Fatal(err)
	}
	if !md.Exists || md.Name != "Foo_Bar" || md.LatestVersion != "1.1.0" {
		t.Errorf("unexpected identity: %+v", md)
	}
	if md.ReleaseCount != 2 {
		t.Errorf("ReleaseCount = %d, want 2 (yanked and empty releases excluded)", md.ReleaseCount)
	}
	if want := time.Date(2024, 1, 2, 3, 4, 5, 0, time.UTC); !md.CreatedAt.Equal(want) {
		t.Errorf("CreatedAt = %v, want %v", md.CreatedAt, want)
	}
	if md.InstallScripts == nil || !*md.InstallScripts {
		t.Errorf("InstallScripts = %v, want true (sdist-only release runs setup.py)", md.InstallScripts)
	}
	if md.RepositoryURL != "https://github.com/acme/foo-bar" || md.Description != "A demo" {
		t.Errorf("RepositoryURL/Description = %q/%q", md.RepositoryURL, md.Description)
	}

	missing, err := p.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.PyPI, Name: "does-not-exist"})
	if err != nil {
		t.Fatal(err)
	}
	if missing.Exists {
		t.Error("404 should be reported as Exists=false")
	}
}

func TestNPMLookup(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.EscapedPath() {
		case "/@acme%2Fwidget":
			w.Write([]byte(`{
			  "name": "@acme/widget", "description": "Widgets",
			  "dist-tags": {"latest": "2.0.0"},
			  "time": {"created": "2025-03-01T00:00:00.000Z", "modified": "2025-04-01T00:00:00.000Z",
			           "1.0.0": "2025-03-01T00:00:01.000Z", "2.0.0": "2025-04-01T00:00:00.000Z"},
			  "maintainers": [{"name": "a"}, {"name": "b"}],
			  "versions": {"1.0.0": {}, "2.0.0": {}}
			}`))
		case "/@acme%2Fwidget/2.0.0":
			w.Write([]byte(`{"scripts": {"test": "jest", "postinstall": "node setup.js"},
			                 "repository": {"type": "git", "url": "git+https://github.com/acme/widget.git"}}`))
		case "/downloads/point/last-week/@acme%2Fwidget":
			w.Write([]byte(`{"downloads": 1234}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	n := &NPM{RegistryURL: srv.URL, DownloadsURL: srv.URL, get: fastGetter(srv.Client())}
	md, err := n.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.NPM, Name: "@ACME/widget"})
	if err != nil {
		t.Fatal(err)
	}
	if !md.Exists || md.LatestVersion != "2.0.0" || md.ReleaseCount != 2 {
		t.Errorf("unexpected metadata: %+v", md)
	}
	if want := time.Date(2025, 3, 1, 0, 0, 0, 0, time.UTC); !md.CreatedAt.Equal(want) {
		t.Errorf("CreatedAt = %v, want %v", md.CreatedAt, want)
	}
	if md.InstallScripts == nil || !*md.InstallScripts {
		t.Error("postinstall script should set InstallScripts")
	}
	if md.MaintainerCount == nil || *md.MaintainerCount != 2 {
		t.Errorf("MaintainerCount = %v, want 2", md.MaintainerCount)
	}
	if md.WeeklyDownloads == nil || *md.WeeklyDownloads != 1234 {
		t.Errorf("WeeklyDownloads = %v, want 1234", md.WeeklyDownloads)
	}
	if md.RepositoryURL != "git+https://github.com/acme/widget.git" {
		t.Errorf("RepositoryURL = %q", md.RepositoryURL)
	}
}

func TestRetriesTransientFailures(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if calls.Add(1) < 3 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Write([]byte(`{"info": {"name": "x", "version": "1"}, "releases": {}, "urls": []}`))
	}))
	defer srv.Close()

	p := &PyPI{BaseURL: srv.URL, get: fastGetter(srv.Client())}
	md, err := p.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.PyPI, Name: "x"})
	if err != nil {
		t.Fatalf("expected success after retries, got %v", err)
	}
	if !md.Exists || calls.Load() != 3 {
		t.Errorf("Exists=%v calls=%d, want true/3", md.Exists, calls.Load())
	}
}

func TestGivesUpAsUnavailable(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer srv.Close()

	p := &PyPI{BaseURL: srv.URL, get: fastGetter(srv.Client())}
	_, err := p.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.PyPI, Name: "x"})
	if !errors.Is(err, ErrUnavailable) {
		t.Fatalf("err = %v, want ErrUnavailable", err)
	}
}

func TestNPMScopeOwnership(t *testing.T) {
	var heads atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.EscapedPath() {
		case "/-/org/acme/package":
			if r.Method != http.MethodHead {
				t.Errorf("scope check used %s, want HEAD", r.Method)
			}
			heads.Add(1)
			w.Write([]byte(`{}`)) // held scope with no packages still answers 200
		case "/-/org/flaky/package":
			w.WriteHeader(http.StatusServiceUnavailable)
		default:
			http.NotFound(w, r) // packages missing; scope "nobody" not found
		}
	}))
	defer srv.Close()
	n := &NPM{RegistryURL: srv.URL, DownloadsURL: srv.URL, get: fastGetter(srv.Client())}

	for _, tc := range []struct {
		name string
		want *bool
	}{
		{"@Acme/made-up", boolPtr(true)},
		{"@nobody/made-up", boolPtr(false)},
		{"@flaky/made-up", nil}, // unavailable: unknown, and the lookup still succeeds
		{"made-up", nil},        // unscoped: not checked
	} {
		md, err := n.Lookup(context.Background(), pkgname.Spec{Ecosystem: pkgname.NPM, Name: tc.name})
		if err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if md.Exists {
			t.Errorf("%s: should not exist", tc.name)
		}
		switch {
		case tc.want == nil && md.ScopeOwned != nil:
			t.Errorf("%s: ScopeOwned = %v, want nil", tc.name, *md.ScopeOwned)
		case tc.want != nil && (md.ScopeOwned == nil || *md.ScopeOwned != *tc.want):
			t.Errorf("%s: ScopeOwned = %v, want %v", tc.name, md.ScopeOwned, *tc.want)
		}
	}
	if heads.Load() != 1 {
		t.Errorf("held scope checked %d times, want 1", heads.Load())
	}
}

func TestScope(t *testing.T) {
	for in, want := range map[string]string{"@acme/widget": "acme", "widget": "", "@broken": "", "": ""} {
		if got := Scope(in); got != want {
			t.Errorf("Scope(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestEscapeNPMName(t *testing.T) {
	for in, want := range map[string]string{
		"left-pad":    "left-pad",
		"@types/node": "@types%2Fnode",
	} {
		if got := escapeNPMName(in); got != want {
			t.Errorf("escapeNPMName(%q) = %q, want %q", in, got, want)
		}
	}
}
