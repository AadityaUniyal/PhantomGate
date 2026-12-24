package manifest

import (
	"fmt"
	"net/url"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// poetry.lock and uv.lock are TOML files with one [[package]] table per installed
// distribution, so both are read with the same TOML reader as pyproject.toml. Each
// [[package]] starts with its name, which is how the flat entry list is split back into
// packages. Every locked package is reported, with its exact version.
//
// Direct dependencies: uv.lock lists the project itself (source virtual, editable, path
// or directory) with the names it depends on, so those are marked direct. poetry.lock
// does not record which packages the project asked for; scanning pyproject.toml along
// with it marks them direct, because ParseFiles merges the flag.

type lockedPackage struct {
	name, version string
	line          int
	source        tomlValue // uv: inline table; poetry: [package.source] keys
	sourceType    string    // poetry: [package.source] type
	sourceURL     string    // poetry: [package.source] url
	deps          []string  // uv: names this package depends on
}

func parsePoetryLockFile(path string) ([]Dependency, []Skipped, error) {
	pkgs, err := readLockedPackages(path)
	if err != nil {
		return nil, nil, err
	}
	var deps []Dependency
	var skipped []Skipped
	for _, p := range pkgs {
		source := fmt.Sprintf("%s:%d", path, p.line)
		if reason := poetrySourceReason(p.sourceType, p.sourceURL); reason != "" {
			skipped = append(skipped, Skipped{Value: p.name + "@" + p.version, Source: source, Reason: reason})
			continue
		}
		d, err := newDependency(pkgname.PyPI, p.name, p.version, source, false)
		if err != nil {
			skipped = append(skipped, Skipped{Value: p.name, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, d)
	}
	return deps, skipped, nil
}

// poetrySourceReason says why a poetry.lock package does not come from PyPI, or "".
func poetrySourceReason(typ, u string) string {
	switch strings.ToLower(typ) {
	case "":
		return ""
	case "git":
		return "not from PyPI (Git dependency)"
	case "directory", "file":
		return "not from PyPI (local path)"
	case "url":
		return "not from PyPI (direct URL)"
	case "legacy":
		if isPyPIIndex(u) {
			return ""
		}
		return "not from PyPI (another package index)"
	}
	return "not from PyPI (source type " + typ + ")"
}

func parseUVLockFile(path string) ([]Dependency, []Skipped, error) {
	pkgs, err := readLockedPackages(path)
	if err != nil {
		return nil, nil, err
	}
	direct := map[string]bool{}
	for _, p := range pkgs {
		if uvLocalProject(p.source) {
			for _, n := range p.deps {
				direct[pkgname.Normalize(pkgname.PyPI, n)] = true
			}
		}
	}
	var deps []Dependency
	var skipped []Skipped
	for _, p := range pkgs {
		source := fmt.Sprintf("%s:%d", path, p.line)
		if t := p.source.table; t["virtual"].str == "." || t["editable"].str == "." {
			continue // the project itself: local code, not a download
		}
		if reason, _ := uvSourceReason(p.source); reason != "" {
			skipped = append(skipped, Skipped{Value: p.name + "@" + p.version, Source: source, Reason: reason})
			continue
		}
		d, err := newDependency(pkgname.PyPI, p.name, p.version, source, direct[pkgname.Normalize(pkgname.PyPI, p.name)])
		if err != nil {
			skipped = append(skipped, Skipped{Value: p.name, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, d)
	}
	return deps, skipped, nil
}

// uvSourceReason says why a uv.lock package does not come from PyPI ("" if it does), and
// whether it is local code.
func uvSourceReason(src tomlValue) (reason string, local bool) {
	if src.kind != tomlTable {
		return "not from PyPI (no source recorded)", false
	}
	t := src.table
	has := func(k string) bool { v, ok := t[k]; return ok && v.kind == tomlString } // the zero tomlValue reads as a string
	switch {
	case has("registry"):
		if isPyPIIndex(t["registry"].str) {
			return "", false
		}
		return "not from PyPI (another package index)", false
	case has("virtual"), has("editable"), has("path"), has("directory"):
		return "not from PyPI (local path)", true
	case has("git"):
		return "not from PyPI (Git dependency)", false
	case has("url"):
		return "not from PyPI (direct URL)", false
	}
	return "not from PyPI (unrecognised source)", false
}

func uvLocalProject(src tomlValue) bool {
	_, local := uvSourceReason(src)
	return local
}

// isPyPIIndex reports whether an index URL is PyPI itself.
func isPyPIIndex(raw string) bool {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	h := strings.ToLower(u.Hostname())
	return h == "pypi.org" || h == "pypi.python.org"
}

// readLockedPackages splits a lockfile's [[package]] tables into packages.
func readLockedPackages(path string) ([]lockedPackage, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, err
	}
	entries, err := parseTOML(string(data))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	var pkgs []lockedPackage
	var cur *lockedPackage
	for _, e := range entries {
		k := e.path
		if len(k) < 2 || k[0] != "package" {
			continue
		}
		if pathIs(k, "package", "name") {
			if e.value.kind != tomlString || e.value.str == "" {
				return nil, fmt.Errorf("%s:%d: package name must be a string", path, e.line)
			}
			pkgs = append(pkgs, lockedPackage{name: e.value.str, line: e.line})
			cur = &pkgs[len(pkgs)-1]
			continue
		}
		if cur == nil {
			return nil, fmt.Errorf("%s:%d: package table without a name", path, e.line)
		}
		switch {
		case pathIs(k, "package", "version"):
			cur.version = e.value.str
		case pathIs(k, "package", "source"):
			cur.source = e.value
		case pathIs(k, "package", "source", "type"):
			cur.sourceType = e.value.str
		case pathIs(k, "package", "source", "url"):
			cur.sourceURL = e.value.str
		case pathIs(k, "package", "dependencies"),
			len(k) == 3 && pathHas(k, "package", "optional-dependencies"),
			len(k) == 3 && pathHas(k, "package", "dev-dependencies"):
			if e.value.kind != tomlArray {
				continue // poetry's [package.dependencies] keys are not needed
			}
			for _, d := range e.value.arr {
				if n, ok := d.table["name"]; d.kind == tomlTable && ok && n.kind == tomlString && n.str != "" {
					cur.deps = append(cur.deps, d.table["name"].str)
				}
			}
		}
	}
	return pkgs, nil
}
