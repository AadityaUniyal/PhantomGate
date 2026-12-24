package manifest

import (
	"fmt"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// yarn.lock comes in two formats. Yarn 1 ("classic") writes its own syntax:
//
//	"@babel/code-frame@^7.0.0", "@babel/code-frame@^7.10.4":
//	  version "7.12.13"
//	  resolved "https://registry.yarnpkg.com/…"
//
// Yarn 2 and later ("Berry") write YAML with a __metadata block, and every entry has a
// resolution such as "lodash@npm:4.17.21". Both list every installed package.
//
// Direct dependencies: Berry lists each workspace (the project itself) with the names it
// depends on, so those are marked direct. Yarn 1 does not record that; scanning
// package.json along with it marks them direct.

func parseYarnLockFile(path string) ([]Dependency, []Skipped, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}
	src := string(data)
	if strings.Contains(src, "\n__metadata:") || strings.HasPrefix(src, "__metadata:") {
		root, err := parseIndentTree(src, splitYAML)
		if err != nil {
			return nil, nil, fmt.Errorf("%s: %w", path, err)
		}
		return yarnBerry(path, root)
	}
	root, err := parseIndentTree(src, splitYarnClassic)
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}
	return yarnClassic(path, root)
}

// splitYarnClassic reads Yarn 1 lines: entry headers ending in ':' and `key "value"` pairs.
func splitYarnClassic(line string) (string, string, error) {
	if strings.HasSuffix(line, ":") {
		return line[:len(line)-1], "", nil
	}
	var key, rest string
	if line[0] == '"' {
		k, n, err := readQuoted(line)
		if err != nil {
			return "", "", err
		}
		key, rest = k, line[n:]
	} else {
		i := strings.IndexByte(line, ' ')
		if i < 0 {
			return "", "", fmt.Errorf("expected 'key value'")
		}
		key, rest = line[:i], line[i:]
	}
	rest = strings.TrimSpace(rest)
	if rest != "" && rest[0] == '"' {
		v, _, err := readQuoted(rest)
		if err != nil {
			return "", "", err
		}
		rest = v
	}
	return key, rest, nil
}

func yarnClassic(path string, root *lnode) ([]Dependency, []Skipped, error) {
	var deps []Dependency
	var skipped []Skipped
	for _, e := range root.kids {
		specs := yarnHeaderSpecs(e.key)
		if len(specs) == 0 {
			return nil, nil, fmt.Errorf("%s:%d: entry has no package specifier", path, e.line)
		}
		name, rng := splitNPMSpecifier(specs[0])
		version := e.get("version")
		source := fmt.Sprintf("%s:%d", path, e.line)
		if real, ok := strings.CutPrefix(rng, "npm:"); ok {
			name, rng = splitNPMSpecifier(real) // alias: downloaded under the real name
		}
		reason := nonRegistrySpec(rng)
		if reason == "" {
			reason = lockNonRegistry(version, e.get("resolved"))
		}
		if reason != "" {
			skipped = append(skipped, Skipped{Value: specs[0], Source: source, Reason: reason})
			continue
		}
		d, err := newDependency(pkgname.NPM, name, version, source, false)
		if err != nil {
			skipped = append(skipped, Skipped{Value: name + "@" + version, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, d)
	}
	return deps, skipped, nil
}

// yarnHeaderSpecs splits a Yarn 1 entry header into its specifiers.
func yarnHeaderSpecs(header string) []string {
	var out []string
	for _, part := range strings.Split(header, ", ") {
		part = strings.TrimSpace(part)
		if part != "" && part[0] == '"' {
			if s, _, err := readQuoted(part); err == nil {
				part = s
			}
		}
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func yarnBerry(path string, root *lnode) ([]Dependency, []Skipped, error) {
	direct := map[string]bool{}
	for _, e := range root.kids {
		_, proto := splitNPMSpecifier(e.get("resolution"))
		if !strings.HasPrefix(proto, "workspace:") {
			continue
		}
		for _, d := range e.list("dependencies") {
			name := d.key
			if real, ok := strings.CutPrefix(d.value, "npm:"); ok && strings.Contains(real[1:], "@") {
				name, _ = splitNPMSpecifier(real) // alias
			}
			direct[pkgname.Normalize(pkgname.NPM, name)] = true
		}
	}

	var deps []Dependency
	var skipped []Skipped
	for _, e := range root.kids {
		if e.key == "__metadata" {
			continue
		}
		res := e.child("resolution")
		if res == nil || res.value == "" {
			return nil, nil, fmt.Errorf("%s:%d: entry has no resolution", path, e.line)
		}
		name, proto := splitNPMSpecifier(res.value)
		source := fmt.Sprintf("%s:%d", path, e.line)
		switch {
		case strings.HasPrefix(proto, "npm:"):
			version := strings.TrimPrefix(proto, "npm:")
			d, err := newDependency(pkgname.NPM, name, version, source, direct[pkgname.Normalize(pkgname.NPM, name)])
			if err != nil {
				skipped = append(skipped, Skipped{Value: res.value, Source: source, Reason: err.Error()})
				continue
			}
			deps = append(deps, d)
		case strings.HasPrefix(proto, "workspace:"):
			continue // the project or one of its workspaces: local code, not a download
		case strings.HasPrefix(proto, "patch:"):
			continue // a local patch on top of a package that has its own npm: entry
		default:
			skipped = append(skipped, Skipped{Value: res.value, Source: source, Reason: berryNonRegistry(proto)})
		}
	}
	return deps, skipped, nil
}

// berryNonRegistry explains a Berry resolution that is not from the npm registry.
func berryNonRegistry(proto string) string {
	l := strings.ToLower(proto)
	switch {
	case strings.Contains(l, "#commit="), strings.HasPrefix(l, "git@"), strings.HasSuffix(strings.SplitN(l, "#", 2)[0], ".git"):
		return "Git dependency"
	}
	if r := nonRegistrySpec(proto); r != "" {
		return r
	}
	return "not from the npm registry"
}
