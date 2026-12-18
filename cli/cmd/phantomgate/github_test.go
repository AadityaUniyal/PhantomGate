package main

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/manifest"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// scanIn runs scan with relative paths from dir, as the GitHub Action does.
func scanIn(t *testing.T, dir string, cfg scanConfig, opts checkOptions, args ...string) (int, string) {
	t.Helper()
	t.Chdir(dir)
	if len(args) == 0 {
		args = []string{"."}
	}
	paths, err := resolveManifests(args)
	if err != nil {
		t.Fatal(err)
	}
	res, err := manifest.ParseFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.baseline != "" {
		var errOut bytes.Buffer
		if cfg.known, err = baselinePackages(cfg.baseline, args, &errOut); err != nil {
			t.Fatal(err)
		}
	}
	if opts.failOn == "" {
		opts.failOn = verdict.LevelBlock
	}
	opts.timeout = 5 * time.Second
	var out, errOut bytes.Buffer
	code := scanWith(context.Background(), res, opts, cfg, testDeps(t, knownPackages()), &out, &errOut)
	return code, out.String()
}

func TestGitHubFormat(t *testing.T) {
	dir := projectDir(t)
	summary := filepath.Join(t.TempDir(), "summary.md")
	outputs := filepath.Join(t.TempDir(), "outputs")
	t.Setenv("GITHUB_STEP_SUMMARY", summary)
	t.Setenv("GITHUB_OUTPUT", outputs)
	t.Setenv("GITHUB_WORKSPACE", dir)

	code, out := scanIn(t, dir, scanConfig{github: true}, checkOptions{})
	if code != exitBlocked {
		t.Errorf("exit %d, want %d", code, exitBlocked)
	}
	lines := strings.Split(out, "\n")
	ann := lines[0]
	for _, want := range []string{
		"::error file=requirements.txt,line=2,title=PhantomGate%3A pypi%3Afastjson-utilz is phantom (risk ",
		"::• ",
	} {
		if !strings.Contains(ann, want) {
			t.Errorf("annotation lacks %q:\n%s", want, ann)
		}
	}
	if strings.Count(out, "::error") != 1 || strings.Contains(out, "::warning") {
		t.Errorf("want exactly one annotation (safe packages get none):\n%s", out)
	}
	if !strings.Contains(out, "PHANTOM  pypi:fastjson-utilz") {
		t.Errorf("text report missing:\n%s", out)
	}

	md, err := os.ReadFile(summary)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"## PhantomGate dependency check", "Checked 3 packages in 2 manifests",
		"| 2 | 0 | 0 | 1 | 0 |", "| `pypi:fastjson-utilz` | phantom |", "**fail**",
		"2 references not checked",
	} {
		if !strings.Contains(string(md), want) {
			t.Errorf("summary lacks %q:\n%s", want, md)
		}
	}
	got, _ := os.ReadFile(outputs)
	if !strings.Contains(string(got), "checked=3\n") || !strings.Contains(string(got), "phantom=1\n") {
		t.Errorf("step outputs = %q", got)
	}
}

// Below the --fail-on level a finding is a warning, not an error.
func TestGitHubWarningBelowPolicy(t *testing.T) {
	t.Setenv("GITHUB_WORKSPACE", "") // CI sets it; paths here are already workspace-relative
	it := scanItem{
		checkResult: checkResult{Ref: "npm:x", Verdict: verdict.Result{Level: verdict.LevelCaution, Score: 40}},
		DeclaredIn:  "web/package.json:7",
	}
	got := annotation(it, checkOptions{failOn: verdict.LevelBlock})
	if !strings.HasPrefix(got, "::warning file=web/package.json,line=7,") {
		t.Errorf("annotation = %s", got)
	}
	if got := annotation(it, checkOptions{failOn: verdict.LevelCaution}); !strings.HasPrefix(got, "::error ") {
		t.Errorf("caution with --fail-on caution = %s", got)
	}
}

func TestSplitSource(t *testing.T) {
	t.Setenv("GITHUB_WORKSPACE", "")
	for src, want := range map[string]struct {
		file string
		line int
	}{
		"requirements.txt:12":   {"requirements.txt", 12},
		"web/package-lock.json": {"web/package-lock.json", 0},
		"./a/pyproject.toml:3":  {"a/pyproject.toml", 3},
		"odd:name.txt":          {"odd:name.txt", 0},
	} {
		if f, l := splitSource(src); f != want.file || l != want.line {
			t.Errorf("splitSource(%q) = %q, %d; want %q, %d", src, f, l, want.file, want.line)
		}
	}
}

// Manifest text must not be able to inject workflow commands or break the summary table.
func TestGitHubEscaping(t *testing.T) {
	if got := escapeProperty("a:b,c%d\ne"); got != "a%3Ab%2Cc%25d%0Ae" {
		t.Errorf("escapeProperty = %q", got)
	}
	if got := escapeData("x\r\n::set-output name=a::b"); strings.ContainsAny(got, "\r\n") {
		t.Errorf("escapeData kept a line break: %q", got)
	}
	if got := neutralise("  ::add-mask::x"); strings.HasPrefix(strings.TrimSpace(got), "::") {
		t.Errorf("neutralise = %q", got)
	}
	if got := cell("a|b<script>`c`"); strings.ContainsAny(got, "<>`") || !strings.Contains(got, `a\|b`) {
		t.Errorf("cell = %q", got)
	}

	dir := t.TempDir()
	writeFile(t, dir, "package.json", `{"dependencies": {"x\n::error::injected": "file:../x"}}`)
	_, out := scanIn(t, dir, scanConfig{github: true}, checkOptions{})
	for _, line := range strings.Split(out, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "::error::injected") {
			t.Errorf("injected workflow command reached the log:\n%s", out)
		}
	}
}

func TestScanBaseline(t *testing.T) {
	root := t.TempDir()
	head, base := filepath.Join(root, "head"), filepath.Join(root, "base")
	for _, d := range []string{head, base, filepath.Join(base, "py")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// requests moved from py/requirements.txt to the root file and react kept its place:
	// neither is new. The phantom is the one package this change adds.
	writeFile(t, head, "requirements.txt", "requests==2.32.3\nfastjson-utilz\n")
	writeFile(t, head, "package.json", `{"dependencies": {"react": "^19.0.0"}}`)
	writeFile(t, base, "requirements.txt", "Requests>=2\n")
	writeFile(t, base, "package.json", `{"dependencies": {"react": "^18.3.1"}}`)

	code, out := scanIn(t, head, scanConfig{baseline: base}, checkOptions{jsonOut: true})
	var rep scanReport
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	if code != exitBlocked || rep.Summary.Packages != 1 || rep.Summary.Unchanged != 2 || rep.Summary.Phantom != 1 {
		t.Errorf("exit %d, summary %+v", code, rep.Summary)
	}

	// Removing the phantom from the change leaves nothing to check.
	writeFile(t, head, "requirements.txt", "requests==2.32.3\n")
	code, out = scanIn(t, head, scanConfig{baseline: base}, checkOptions{})
	if code != exitAllowed || !strings.Contains(out, "0 packages added · 2 unchanged, not checked") {
		t.Errorf("exit %d:\n%s", code, out)
	}
}

// A manifest new in this change, or unreadable in the baseline, is checked in full.
func TestScanBaselineMissingOrBroken(t *testing.T) {
	root := t.TempDir()
	head, base := filepath.Join(root, "head"), filepath.Join(root, "base")
	os.MkdirAll(head, 0o755)
	os.MkdirAll(base, 0o755)
	writeFile(t, head, "requirements.txt", "requests\n")
	writeFile(t, head, "pyproject.toml", "[project]\nname = \"x\"\ndependencies = [\"fastjson-utilz\"]\n")
	writeFile(t, base, "pyproject.toml", "[project]\ndependencies = [\"fastjson-utilz\",\n") // broken

	code, out := scanIn(t, head, scanConfig{baseline: base}, checkOptions{jsonOut: true})
	var rep scanReport
	if err := json.Unmarshal([]byte(out), &rep); err != nil {
		t.Fatal(err)
	}
	if code != exitBlocked || rep.Summary.Packages != 2 || rep.Summary.Unchanged != 0 {
		t.Errorf("exit %d, summary %+v", code, rep.Summary)
	}

	var errOut bytes.Buffer
	if _, err := baselinePackages(base, []string{filepath.Join(root, "abs")}, &errOut); err == nil {
		t.Error("absolute path with --baseline: want an error")
	}
}

func TestScanFormatFlag(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := run(context.Background(), []string{"scan", "--format", "xml", "."}, &out, &errOut); code != exitUsage {
		t.Errorf("--format xml: exit %d", code)
	}
	if code := run(context.Background(), []string{"scan", "--json", "--format", "github", "."}, &out, &errOut); code != exitUsage {
		t.Errorf("--json with --format github: exit %d", code)
	}
}
