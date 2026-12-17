package manifest

import (
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"
)

func write(t *testing.T, dir, name, content string) string {
	t.Helper()
	p := filepath.Join(dir, name)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func refs(deps []Dependency) []string {
	out := make([]string, len(deps))
	for i, d := range deps {
		out[i] = d.Ref
	}
	sort.Strings(out)
	return out
}

func reasons(skipped []Skipped) map[string]string {
	out := map[string]string{}
	for _, s := range skipped {
		out[s.Value] = s.Reason
	}
	return out
}

func parse(t *testing.T, paths ...string) Result {
	t.Helper()
	res, err := ParseFiles(paths)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestRequirements(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, "base.txt", "# shared\nrequests==2.32.3  # pinned\nurllib3>=2\n")
	p := write(t, dir, "requirements.txt", strings.Join([]string{
		"-r base.txt",
		"--index-url https://pypi.org/simple",
		"Django[argon2,bcrypt] >= 5.0, < 6 ; python_version >= '3.10'",
		"numpy==1.26.*",
		"black==24.4.2 \\",
		"    --hash=sha256:0000000000000000000000000000000000000000000000000000000000000000",
		"-e ./libs/internal",
		"./wheels/private-1.0-py3-none-any.whl",
		"mypkg @ https://example.com/mypkg-1.0.tar.gz",
		"git+https://github.com/org/repo.git#egg=repo",
		"Foo_Bar.baz",
		"",
	}, "\n"))

	res := parse(t, p)
	want := []string{"pypi:Django", "pypi:Foo_Bar.baz", "pypi:black@24.4.2", "pypi:numpy", "pypi:requests@2.32.3", "pypi:urllib3"}
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, want) {
		t.Errorf("deps = %v\nwant %v", got, want)
	}
	r := reasons(res.Skipped)
	for _, v := range []string{"./libs/internal", "./wheels/private-1.0-py3-none-any.whl", "mypkg @ https://example.com/mypkg-1.0.tar.gz", "git+https://github.com/org/repo.git#egg=repo"} {
		if r[v] == "" {
			t.Errorf("%q not reported as skipped; skipped = %v", v, r)
		}
	}
	for _, d := range res.Dependencies {
		if d.Ref == "pypi:black@24.4.2" && !strings.HasSuffix(d.Source, "requirements.txt:5") {
			t.Errorf("black source = %q, want line 5 (start of the continued line)", d.Source)
		}
		if d.Ref == "pypi:requests@2.32.3" && !strings.HasSuffix(d.Source, "base.txt:2") {
			t.Errorf("requests source = %q, want base.txt:2", d.Source)
		}
	}
}

func TestRequirementsIncludeCycle(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, "a-requirements.txt", "-r b-requirements.txt\nflask\n")
	write(t, dir, "b-requirements.txt", "-r a-requirements.txt\nclick\n")
	res := parse(t, filepath.Join(dir, "a-requirements.txt"))
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, []string{"pypi:click", "pypi:flask"}) {
		t.Errorf("deps = %v", got)
	}
}

func TestPyProject(t *testing.T) {
	dir := t.TempDir()
	p := write(t, dir, "pyproject.toml", `
[build-system]
requires = ["hatchling>=1.20"]
build-backend = "hatchling.build"

[project]
name = "demo"
version = "0.1.0"
description = """
A demo with [brackets], "quotes" and # not-a-comment
dependencies = ["fake-from-description"]
"""
requires-python = ">=3.10"
dependencies = [
  "httpx[http2]>=0.27",   # comment with ] bracket
  'pydantic==2.8.2',
  "tomli; python_version < '3.11'",
  "local-thing @ file:///tmp/local-thing",
]

[project.optional-dependencies]
dev = ["pytest>=8", "ruff==0.6.1"]

[project.urls]
Homepage = "https://example.com"

[dependency-groups]
test = ["coverage[toml]", {include-group = "lint"}]
lint = ["mypy"]

[tool.poetry.dependencies]
python = "^3.10"
rich = "13.7.1"
typer = { version = "^0.12", extras = ["all"] }
internal-lib = { path = "../internal-lib", develop = true }
forked = { git = "https://github.com/org/forked.git", branch = "main" }

[tool.poetry.group.docs.dependencies]
mkdocs = "^1.6"

[tool.poetry.dependencies.uvicorn]
version = "0.30.1"
extras = ["standard"]

[[tool.mypy.overrides]]
module = "x.*"
ignore_missing_imports = true
`)
	res := parse(t, p)
	want := []string{
		"pypi:coverage", "pypi:hatchling", "pypi:httpx", "pypi:mkdocs", "pypi:mypy",
		"pypi:pydantic@2.8.2", "pypi:pytest", "pypi:rich@13.7.1", "pypi:ruff@0.6.1",
		"pypi:tomli", "pypi:typer", "pypi:uvicorn@0.30.1",
	}
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, want) {
		t.Errorf("deps = %v\nwant %v", got, want)
	}
	r := reasons(res.Skipped)
	for _, v := range []string{"internal-lib", "forked", "local-thing @ file:///tmp/local-thing"} {
		if r[v] == "" {
			t.Errorf("%q not reported as skipped; skipped = %v", v, r)
		}
	}
	for _, d := range res.Dependencies {
		if d.Ref == "pypi:pydantic@2.8.2" && !strings.HasSuffix(d.Source, "pyproject.toml:16") {
			t.Errorf("pydantic source = %q, want line 16", d.Source)
		}
	}
}

func TestPyProjectErrors(t *testing.T) {
	for name, src := range map[string]string{
		"unterminated array":  "[project]\ndependencies = [\"a\",\n",
		"unterminated string": "[project]\ndependencies = [\"a]\n",
		"missing equals":      "[project]\ndependencies [\"a\"]\n",
		"bad header":          "[project\n",
	} {
		t.Run(name, func(t *testing.T) {
			p := write(t, t.TempDir(), "pyproject.toml", src)
			if _, err := ParseFiles([]string{p}); err == nil {
				t.Error("expected a parse error")
			}
		})
	}
}

func TestPackageJSON(t *testing.T) {
	p := write(t, t.TempDir(), "package.json", `{
  "name": "demo",
  "dependencies": {
    "react": "^18.3.1",
    "lodash": "4.17.21",
    "@types/node": "~20.14.0",
    "my-react": "npm:react@18.3.1",
    "scoped-alias": "npm:@babel/core@^7.24.0",
    "local": "file:../local",
    "ws": "workspace:*",
    "forked": "github:org/forked#main",
    "shorthand": "org/repo",
    "tarball": "https://example.com/pkg.tgz"
  },
  "devDependencies": { "typescript": "5.5.4", "react": "^18.3.1" }
}`)
	res := parse(t, p)
	want := []string{"npm:@babel/core", "npm:@types/node", "npm:lodash@4.17.21", "npm:react@18.3.1", "npm:typescript@5.5.4"} // alias pins react
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, want) {
		t.Errorf("deps = %v\nwant %v", got, want)
	}
	if len(res.Skipped) != 5 {
		t.Errorf("skipped %d, want 5: %+v", len(res.Skipped), res.Skipped)
	}
	for _, d := range res.Dependencies {
		if d.Ref == "npm:lodash@4.17.21" && !strings.HasSuffix(d.Source, "package.json:5") {
			t.Errorf("lodash source = %q, want line 5", d.Source)
		}
	}
}

func TestPackageLockV3(t *testing.T) {
	p := write(t, t.TempDir(), "package-lock.json", `{
  "name": "demo", "lockfileVersion": 3, "requires": true,
  "packages": {
    "": { "name": "demo", "dependencies": { "express": "^4.19.2", "my-react": "npm:react@18.3.1" }, "devDependencies": { "vitest": "^2.0.0" } },
    "node_modules/express": { "version": "4.19.2", "resolved": "https://registry.npmjs.org/express/-/express-4.19.2.tgz" },
    "node_modules/express/node_modules/debug": { "version": "2.6.9" },
    "node_modules/debug": { "version": "4.3.5" },
    "node_modules/my-react": { "name": "react", "version": "18.3.1" },
    "node_modules/vitest": { "version": "2.0.5", "dev": true },
    "node_modules/@scope/pkg": { "version": "1.0.0" },
    "node_modules/from-git": { "version": "1.0.0", "resolved": "git+ssh://git@github.com/org/from-git.git#abc" },
    "node_modules/ws-link": { "resolved": "packages/ws", "link": true },
    "packages/ws": { "name": "ws-link", "version": "0.0.0" }
  }
}`)
	res := parse(t, p)
	want := []string{"npm:@scope/pkg@1.0.0", "npm:debug@4.3.5", "npm:express@4.19.2", "npm:react@18.3.1", "npm:vitest@2.0.5"}
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, want) {
		t.Errorf("deps = %v\nwant %v", got, want)
	}
	direct := map[string]bool{}
	for _, d := range res.Dependencies {
		direct[d.Ref] = d.Direct
	}
	if !direct["npm:express@4.19.2"] || !direct["npm:react@18.3.1"] || !direct["npm:vitest@2.0.5"] || direct["npm:debug@4.3.5"] {
		t.Errorf("direct flags wrong: %v", direct)
	}
	if r := reasons(res.Skipped); r["from-git@1.0.0"] == "" {
		t.Errorf("git dependency not skipped: %v", r)
	}
}

func TestPackageLockV1(t *testing.T) {
	p := write(t, t.TempDir(), "package-lock.json", `{
  "name": "old", "lockfileVersion": 1,
  "dependencies": {
    "chalk": { "version": "2.4.2", "dependencies": { "supports-color": { "version": "5.5.0" } } },
    "aliased": { "version": "npm:left-pad@1.3.0" },
    "local": { "version": "file:../local" }
  }
}`)
	res := parse(t, p)
	want := []string{"npm:chalk@2.4.2", "npm:left-pad@1.3.0", "npm:supports-color@5.5.0"}
	if got := refs(res.Dependencies); !reflect.DeepEqual(got, want) {
		t.Errorf("deps = %v\nwant %v", got, want)
	}
	if len(res.Skipped) != 1 {
		t.Errorf("skipped = %+v", res.Skipped)
	}
}

func TestMergeAcrossFiles(t *testing.T) {
	dir := t.TempDir()
	lock := write(t, dir, "package-lock.json", `{"lockfileVersion":3,"packages":{"":{},"node_modules/react":{"version":"18.3.1"}}}`)
	pkg := write(t, dir, "package.json", `{"dependencies":{"React":"^18"}}`)
	res := parse(t, lock, pkg)
	if len(res.Dependencies) != 1 {
		t.Fatalf("deps = %v", refs(res.Dependencies))
	}
	d := res.Dependencies[0]
	if d.Ref != "npm:react@18.3.1" || !d.Direct {
		t.Errorf("merged dependency = %+v, want the locked version marked direct", d)
	}
}

func TestDiscover(t *testing.T) {
	dir := t.TempDir()
	for _, n := range []string{"requirements.txt", "requirements-dev.txt", "constraints.txt", "pyproject.toml", "package.json", "package-lock.json", "README.md", "setup.cfg"} {
		write(t, dir, n, "")
	}
	write(t, dir, "sub/requirements.txt", "")
	got, err := Discover(dir)
	if err != nil {
		t.Fatal(err)
	}
	for i := range got {
		got[i] = filepath.Base(got[i])
	}
	want := []string{"package-lock.json", "package.json", "pyproject.toml", "requirements-dev.txt", "requirements.txt"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("Discover = %v, want %v", got, want)
	}
}

func TestUnsupportedFile(t *testing.T) {
	p := write(t, t.TempDir(), "yarn.lock", "")
	if _, err := ParseFiles([]string{p}); err == nil || !strings.Contains(err.Error(), "unsupported") {
		t.Errorf("err = %v, want unsupported manifest", err)
	}
}
