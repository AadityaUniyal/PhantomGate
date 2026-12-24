// Package manifest extracts dependencies from Python and npm manifests and lockfiles.
//
// Parsers are deliberately strict about what they report: anything that is not a plain
// registry package (local paths, Git or URL references, workspace links) is returned as
// Skipped with a reason, never silently dropped, so a scan can't look cleaner than it is.
package manifest

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// Dependency is one registry package referenced by a manifest.
type Dependency struct {
	Spec   pkgname.Spec `json:"-"`
	Ref    string       `json:"ref"`    // "<ecosystem>:<name>[@version]"
	Source string       `json:"source"` // file, with line number when known
	Direct bool         `json:"direct"` // declared by the project rather than pulled in transitively
}

// Skipped is a reference that is not checked against a registry.
type Skipped struct {
	Value  string `json:"value"`
	Source string `json:"source"`
	Reason string `json:"reason"`
}

// Result is what one or more manifests contain.
type Result struct {
	Files        []string     `json:"files"`
	Dependencies []Dependency `json:"dependencies"`
	Skipped      []Skipped    `json:"skipped,omitempty"`
}

// Kind identifies a manifest format.
type Kind string

const (
	Requirements   Kind = "requirements.txt"
	PyProject      Kind = "pyproject.toml"
	PackageJSON    Kind = "package.json"
	PackageLock    Kind = "package-lock.json"
	PoetryLock     Kind = "poetry.lock"
	UVLock         Kind = "uv.lock"
	YarnLock       Kind = "yarn.lock"
	PnpmLock       Kind = "pnpm-lock.yaml"
	unknownKind    Kind = ""
	maxFileSize         = 32 << 20
	maxIncludeHops      = 10
)

// DetectKind infers the format from the file name.
func DetectKind(path string) Kind {
	base := strings.ToLower(filepath.Base(path))
	switch {
	case base == "pyproject.toml":
		return PyProject
	case base == "package.json":
		return PackageJSON
	case base == "package-lock.json" || base == "npm-shrinkwrap.json":
		return PackageLock
	case base == "poetry.lock":
		return PoetryLock
	case base == "uv.lock":
		return UVLock
	case base == "yarn.lock":
		return YarnLock
	case base == "pnpm-lock.yaml":
		return PnpmLock
	case strings.HasSuffix(base, ".txt") && (strings.Contains(base, "requirement") || strings.HasPrefix(base, "constraints")):
		return Requirements
	case strings.HasSuffix(base, ".in") && strings.Contains(base, "requirement"):
		return Requirements
	}
	return unknownKind
}

// Discover lists supported manifests directly inside dir (not recursive).
func Discover(dir string) ([]string, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var found []string
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if strings.HasPrefix(strings.ToLower(name), "constraints") {
			continue // constraints restrict versions; they never install anything
		}
		if DetectKind(name) != unknownKind {
			found = append(found, filepath.Join(dir, name))
		}
	}
	sort.Strings(found)
	return found, nil
}

// ParseFiles parses each path and merges the results, de-duplicating packages by
// ecosystem and normalized name. A package is Direct if any manifest declares it directly.
func ParseFiles(paths []string) (Result, error) {
	var res Result
	index := map[string]int{}
	for _, p := range paths {
		kind := DetectKind(p)
		if kind == unknownKind {
			return Result{}, fmt.Errorf("%s: unsupported manifest (supported: requirements*.txt, pyproject.toml, poetry.lock, uv.lock, package.json, package-lock.json, yarn.lock, pnpm-lock.yaml)", p)
		}
		var (
			deps []Dependency
			skip []Skipped
			err  error
		)
		switch kind {
		case Requirements:
			deps, skip, err = parseRequirementsFile(p, map[string]bool{}, 0)
		case PyProject:
			deps, skip, err = parsePyProjectFile(p)
		case PackageJSON:
			deps, skip, err = parsePackageJSONFile(p)
		case PackageLock:
			deps, skip, err = parsePackageLockFile(p)
		case PoetryLock:
			deps, skip, err = parsePoetryLockFile(p)
		case UVLock:
			deps, skip, err = parseUVLockFile(p)
		case YarnLock:
			deps, skip, err = parseYarnLockFile(p)
		case PnpmLock:
			deps, skip, err = parsePnpmLockFile(p)
		}
		if err != nil {
			return Result{}, err
		}
		res.Files = append(res.Files, p)
		res.Skipped = append(res.Skipped, skip...)
		for _, d := range deps {
			key := string(d.Spec.Ecosystem) + ":" + d.Spec.Normalized()
			if i, ok := index[key]; ok {
				res.Dependencies[i].Direct = res.Dependencies[i].Direct || d.Direct
				continue
			}
			index[key] = len(res.Dependencies)
			res.Dependencies = append(res.Dependencies, d)
		}
	}
	return res, nil
}

func newDependency(eco pkgname.Ecosystem, name, version, source string, direct bool) (Dependency, error) {
	s := pkgname.Spec{Ecosystem: eco, Name: name, Version: version}
	if err := s.Validate(); err != nil {
		return Dependency{}, err
	}
	return Dependency{Spec: s, Ref: s.String(), Source: source, Direct: direct}, nil
}

func readFile(path string) ([]byte, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if info.Size() > maxFileSize {
		return nil, fmt.Errorf("%s: file is larger than %d MB", path, maxFileSize>>20)
	}
	return os.ReadFile(path)
}
