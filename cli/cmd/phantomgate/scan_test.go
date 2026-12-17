package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/manifest"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/registry"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

func writeFile(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func scan(t *testing.T, d deps, opts checkOptions, verbose bool, dir string) (int, string) {
	t.Helper()
	paths, err := resolveManifests([]string{dir})
	if err != nil {
		t.Fatal(err)
	}
	res, err := manifest.ParseFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	if opts.failOn == "" {
		opts.failOn = verdict.LevelBlock
	}
	if opts.timeout == 0 {
		opts.timeout = 5 * time.Second
	}
	var out, errOut bytes.Buffer
	code := scanAll(context.Background(), res, opts, verbose, d, &out, &errOut)
	return code, out.String()
}

func projectDir(t *testing.T) string {
	dir := t.TempDir()
	writeFile(t, dir, "requirements.txt", "requests==2.32.3\nfastjson-utilz\n-e ./libs/internal\n")
	writeFile(t, dir, "package.json", `{"dependencies": {"react": "^18.3.1", "local": "file:../local"}}`)
	return dir
}

func knownPackages() *fakeClient {
	react := established()
	react.Ecosystem, react.Name = "npm", "react"
	return &fakeClient{byName: map[string]*registry.Metadata{"requests": established(), "react": react}}
}

func TestScanJSON(t *testing.T) {
	code, out := scan(t, testDeps(t, knownPackages()), checkOptions{jsonOut: true}, false, projectDir(t))
	if code != exitBlocked {
		t.Errorf("exit %d, want %d (fastjson-utilz is a phantom)", code, exitBlocked)
	}
	var rep scanReport
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatalf("invalid JSON: %v\n%s", err, out)
	}
	want := scanSummary{Packages: 3, Safe: 2, Phantom: 1, Skipped: 2}
	if rep.Summary != want {
		t.Errorf("summary = %+v, want %+v", rep.Summary, want)
	}
	if len(rep.Files) != 2 || len(rep.Results) != 3 {
		t.Fatalf("files %v, results %d", rep.Files, len(rep.Results))
	}
	// Results keep manifest order, with where each package was declared.
	first := rep.Results[0]
	if first.Ref != "npm:react" || !first.Direct || !strings.HasSuffix(first.DeclaredIn, "package.json:1") {
		t.Errorf("first result = %+v", first)
	}
	phantom := rep.Results[2]
	if phantom.Verdict.Level != verdict.LevelPhantom || !strings.HasSuffix(phantom.DeclaredIn, "requirements.txt:2") {
		t.Errorf("phantom result = %+v", phantom)
	}
}

func TestScanText(t *testing.T) {
	code, out := scan(t, testDeps(t, knownPackages()), checkOptions{}, false, projectDir(t))
	if code != exitBlocked {
		t.Errorf("exit %d", code)
	}
	for _, want := range []string{
		"3 packages", "◌ 1 phantom", "· 2 skipped",
		"PHANTOM  pypi:fastjson-utilz", "requirements.txt:2 · direct",
		"Not checked (not from a registry)", "./libs/internal",
		"2 safe packages hidden",
	} {
		if !strings.Contains(out, want) {
			t.Errorf("output lacks %q:\n%s", want, out)
		}
	}
	if strings.Contains(out, "SAFE") {
		t.Errorf("safe packages listed without --verbose:\n%s", out)
	}
	if _, verbose := scan(t, testDeps(t, knownPackages()), checkOptions{}, true, projectDir(t)); !strings.Contains(verbose, "SAFE     pypi:requests@2.32.3") {
		t.Errorf("--verbose output lacks safe packages:\n%s", verbose)
	}
}

func TestScanAllSafe(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, dir, "requirements.txt", "requests\n")
	code, out := scan(t, testDeps(t, knownPackages()), checkOptions{}, false, dir)
	if code != exitAllowed || !strings.Contains(out, "No risky dependencies found") {
		t.Errorf("exit %d, output:\n%s", code, out)
	}
}

// Many packages are checked concurrently, each once, with results in input order.
func TestScanManyPackagesConcurrently(t *testing.T) {
	dir := t.TempDir()
	var b strings.Builder
	for i := range 60 {
		fmt.Fprintf(&b, "pkg-%02d\n", i)
	}
	writeFile(t, dir, "requirements.txt", b.String())
	fc := &fakeClient{}
	_, out := scan(t, testDeps(t, fc), checkOptions{jsonOut: true}, false, dir)
	var rep scanReport
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatal(err)
	}
	if fc.calls.Load() != 60 {
		t.Errorf("registry calls = %d, want 60", fc.calls.Load())
	}
	for i, r := range rep.Results {
		if want := fmt.Sprintf("pypi:pkg-%02d", i); r.Ref != want {
			t.Fatalf("result %d = %s, want %s (order lost)", i, r.Ref, want)
		}
	}
}

func TestScanNoManifests(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := run(context.Background(), []string{"scan", t.TempDir()}, &out, &errOut); code != exitUsage {
		t.Errorf("exit %d, want %d", code, exitUsage)
	}
	if !strings.Contains(errOut.String(), "no supported manifests") {
		t.Errorf("stderr = %q", errOut.String())
	}
}

func TestScanMalformedManifest(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, dir, "pyproject.toml", "[project]\ndependencies = [\"a\",\n")
	var out, errOut bytes.Buffer
	if code := run(context.Background(), []string{"scan", dir}, &out, &errOut); code != exitUsage {
		t.Errorf("exit %d, want %d", code, exitUsage)
	}
	if !strings.Contains(errOut.String(), "pyproject.toml") {
		t.Errorf("stderr = %q, want the file named", errOut.String())
	}
}
