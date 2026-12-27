package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/cache"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/registry"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

type fakeClient struct {
	byName map[string]*registry.Metadata
	err    error
	calls  atomic.Int32 // checks run concurrently
}

func (f *fakeClient) Lookup(_ context.Context, s pkgname.Spec) (*registry.Metadata, error) {
	f.calls.Add(1)
	if f.err != nil {
		return nil, f.err
	}
	if md, ok := f.byName[s.Normalized()]; ok {
		return md, nil
	}
	return &registry.Metadata{Ecosystem: s.Ecosystem, Name: s.Name}, nil // not found
}

var testNow = time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)

func testDeps(t *testing.T, fc *fakeClient) deps {
	return deps{
		clients: func(pkgname.Ecosystem) (registry.Client, error) { return fc, nil },
		store:   cache.Open(filepath.Join(t.TempDir(), "v.json")),
		now:     func() time.Time { return testNow },
	}
}

func established() *registry.Metadata {
	dl := int64(1_000_000)
	no := false
	return &registry.Metadata{
		Ecosystem: pkgname.PyPI, Name: "requests", Exists: true,
		CreatedAt: testNow.AddDate(-10, 0, 0), ReleaseCount: 150,
		RepositoryURL: "https://github.com/psf/requests", Description: "HTTP",
		InstallScripts: &no, WeeklyDownloads: &dl,
	}
}

func check(t *testing.T, d deps, opts checkOptions, refs ...string) (int, string) {
	t.Helper()
	var specs []pkgname.Spec
	for _, r := range refs {
		s, err := pkgname.Parse(r)
		if err != nil {
			t.Fatal(err)
		}
		specs = append(specs, s)
	}
	if opts.failOn == "" {
		opts.failOn = "block" // same default as the flag
	}
	if opts.timeout == 0 {
		opts.timeout = time.Second
	}
	var out, errOut bytes.Buffer
	code := checkAll(context.Background(), specs, opts, d, &out, &errOut)
	return code, out.String()
}

func TestCheckExitCodes(t *testing.T) {
	fc := &fakeClient{byName: map[string]*registry.Metadata{"requests": established()}}
	d := testDeps(t, fc)

	if code, out := check(t, d, checkOptions{}, "pypi:requests"); code != exitAllowed || !strings.Contains(out, "SAFE") {
		t.Errorf("established package: code %d, output:\n%s", code, out)
	}
	if code, out := check(t, d, checkOptions{}, "pypi:fastjson-utilz"); code != exitBlocked || !strings.Contains(out, "PHANTOM") {
		t.Errorf("missing package: code %d, output:\n%s", code, out)
	}
}

func TestCheckUsesCache(t *testing.T) {
	fc := &fakeClient{byName: map[string]*registry.Metadata{"requests": established()}}
	d := testDeps(t, fc)

	check(t, d, checkOptions{}, "pypi:requests")
	_, out := check(t, d, checkOptions{}, "pypi:Requests") // same package after normalization
	if fc.calls.Load() != 1 {
		t.Errorf("registry calls = %d, want 1 (second check should hit cache)", fc.calls.Load())
	}
	if !strings.Contains(out, "(cached)") {
		t.Errorf("expected cached marker in:\n%s", out)
	}
}

func TestCheckUnavailable(t *testing.T) {
	fc := &fakeClient{err: registry.ErrUnavailable}
	d := testDeps(t, fc)

	if code, _ := check(t, d, checkOptions{}, "npm:left-pad"); code != exitAllowed {
		t.Errorf("fail-open: code %d, want %d", code, exitAllowed)
	}
	if code, _ := check(t, d, checkOptions{failClosed: true}, "npm:left-pad"); code != exitUnavailable {
		t.Errorf("fail-closed: code %d, want %d", code, exitUnavailable)
	}
}

func TestCheckJSON(t *testing.T) {
	fc := &fakeClient{}
	_, out := check(t, testDeps(t, fc), checkOptions{jsonOut: true}, "npm:not-a-real-pkg-xyz")
	var got []checkResult
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, out)
	}
	if len(got) != 1 || got[0].Verdict.Level != "phantom" || got[0].Package != "npm:not-a-real-pkg-xyz" {
		t.Errorf("unexpected JSON result: %+v", got)
	}
}

func TestRunUsageErrors(t *testing.T) {
	var out, errOut bytes.Buffer
	for _, args := range [][]string{
		{},
		{"bogus"},
		{"check"},
		{"check", "requests"},
		{"check", "--fail-on", "safe", "pypi:requests"},
	} {
		if code := run(context.Background(), args, &out, &errOut); code != exitUsage {
			t.Errorf("run(%q) = %d, want %d", args, code, exitUsage)
		}
	}
}

type fakeService struct {
	byName map[string]verdict.Result
	err    error
	calls  atomic.Int32
}

func (f *fakeService) Lookup(_ context.Context, s pkgname.Spec) (verdict.Result, bool, error) {
	f.calls.Add(1)
	if f.err != nil {
		return verdict.Result{}, false, f.err
	}
	v, ok := f.byName[s.Normalized()]
	return v, ok, nil
}

func TestServiceVerdictTakesPrecedence(t *testing.T) {
	fc := &fakeClient{byName: map[string]*registry.Metadata{"requests": established()}}
	fs := &fakeService{byName: map[string]verdict.Result{
		"requests": {Level: verdict.LevelBlock, Score: 95, EngineVersion: "static-2026.12.27",
			Reasons: []verdict.Reason{{Signal: "credential_access", Message: "Reads ~/.aws/credentials.", Weight: 60}}},
	}}
	d := testDeps(t, fc)
	d.service = fs

	code, out := check(t, d, checkOptions{failOn: verdict.LevelBlock}, "pypi:requests")
	if code != exitBlocked || !strings.Contains(out, "BLOCK") || !strings.Contains(out, "PhantomGate analysis") {
		t.Errorf("code %d, output:\n%s", code, out)
	}
	if fc.calls.Load() != 0 {
		t.Errorf("registry was queried %d times despite a service verdict", fc.calls.Load())
	}
}

func TestServiceMissFallsBackToRegistry(t *testing.T) {
	fc := &fakeClient{byName: map[string]*registry.Metadata{"requests": established()}}
	d := testDeps(t, fc)
	d.service = &fakeService{}

	_, out := check(t, d, checkOptions{jsonOut: true}, "pypi:requests")
	var got []checkResult
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if got[0].Source != "registry" || got[0].Verdict.Level != verdict.LevelSafe || got[0].ServiceError != "" {
		t.Errorf("unexpected result %+v", got[0])
	}
}

func TestServiceDownDegradesGracefully(t *testing.T) {
	fc := &fakeClient{}
	d := testDeps(t, fc)
	d.service = &fakeService{err: errors.New("phantomgate service unavailable: dial tcp: timeout")}

	code, out := check(t, d, checkOptions{jsonOut: true}, "npm:not-a-real-pkg-xyz")
	var got []checkResult
	if err := json.Unmarshal([]byte(out), &got); err != nil {
		t.Fatal(err)
	}
	if code != exitBlocked || got[0].Verdict.Level != verdict.LevelPhantom || got[0].Source != "registry" {
		t.Errorf("code %d, result %+v", code, got[0])
	}
	if !strings.Contains(got[0].ServiceError, "unavailable") {
		t.Errorf("ServiceError = %q, want the fallback reason recorded", got[0].ServiceError)
	}
}

// Regression: the default policy must fail on a service BLOCK verdict, not only on phantoms.
func TestDefaultFailOnBlocksServiceBlock(t *testing.T) {
	d := testDeps(t, &fakeClient{})
	d.service = &fakeService{byName: map[string]verdict.Result{"evil-pkg": {Level: verdict.LevelBlock, Score: 90}}}
	if code, out := check(t, d, checkOptions{}, "npm:evil-pkg"); code != exitBlocked {
		t.Errorf("code %d, want %d; output:\n%s", code, exitBlocked, out)
	}
}
