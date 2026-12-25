package manifest

import (
	"fmt"
	"strconv"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// pnpm-lock.yaml lists every installed package under packages:, keyed by name and version.
// The key format depends on lockfileVersion:
//
//	5.x  (pnpm 7):    /lodash/4.17.21   /@babel/core/7.22.0_supports-color@8.1.1
//	6.0  (pnpm 8):    /lodash@4.17.21   /@babel/core@7.22.0(supports-color@8.1.1)
//	9.0  (pnpm 9+):   lodash@4.17.21    '@babel/core@7.22.0'
//
// Registry packages have a plain version; anything else (Git, tarball URLs, local folders)
// is listed as not checked. Direct dependencies are read from importers: (workspaces) or,
// in older single-project lockfiles, from the top-level dependency sections.

// configDependencies and packageManagerDependencies are tooling the project pins in its
// lockfile (pnpm 10 and later); they are installed from the registry like any other.
var pnpmDepSections = []string{"dependencies", "devDependencies", "optionalDependencies",
	"configDependencies", "packageManagerDependencies"}

func parsePnpmLockFile(path string) ([]Dependency, []Skipped, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}
	// Newer pnpm releases write several documents separated by "---": a YAML document for
	// the project's tooling (configDependencies, packageManagerDependencies) and the main
	// lockfile, which from lockfileVersion 13.0 is JSON. Each is read on its own, with the
	// other documents' lines blanked so that line numbers stay right.
	lines := strings.Split(string(data), "\n")
	var deps []Dependency
	var skipped []Skipped
	start := 0
	for i := 0; i <= len(lines); i++ {
		if i < len(lines) && strings.TrimRight(lines[i], "\r") != "---" {
			continue
		}
		doc := make([]string, len(lines))
		copy(doc[start:i], lines[start:i])
		text := strings.Join(doc, "\n")
		start = i + 1
		if strings.TrimSpace(text) == "" {
			continue
		}
		var d []Dependency
		var s []Skipped
		if strings.HasPrefix(strings.TrimSpace(text), "{") {
			d, s, err = pnpmJSON(path, text)
		} else {
			d, s, err = pnpmYAML(path, text)
		}
		if err != nil {
			return nil, nil, err
		}
		deps, skipped = append(deps, d...), append(skipped, s...)
	}
	if len(deps)+len(skipped) == 0 {
		if _, _, err := pnpmYAML(path, string(data)); err != nil {
			return nil, nil, err // report a missing or unsupported lockfileVersion
		}
	}
	return deps, skipped, nil
}

func pnpmYAML(path, text string) ([]Dependency, []Skipped, error) {
	root, err := parseIndentTree(text, splitYAML)
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}
	lv := root.child("lockfileVersion")
	if lv == nil {
		return nil, nil, fmt.Errorf("%s: no lockfileVersion", path)
	}
	major, err := strconv.Atoi(strings.SplitN(lv.value, ".", 2)[0])
	if err != nil || major < 5 || major > 9 {
		return nil, nil, fmt.Errorf("%s: unsupported lockfileVersion %q (supported: 5.x, 6.0, 9.0, 13.0)", path, lv.value)
	}

	direct := map[string]bool{}
	importers := []*lnode{root}
	if imp := root.child("importers"); imp != nil {
		importers = imp.kids
	}
	for _, project := range importers {
		for _, section := range pnpmDepSections {
			for _, d := range project.list(section) {
				version := d.value // 5.x: "name: 1.2.3"
				if v := d.child("version"); v != nil {
					version = v.value // 6.0 and 9.0: {specifier, version}
				}
				if strings.HasPrefix(version, "link:") {
					continue // a workspace package
				}
				name := d.key
				if n, _ := pnpmAlias(version); n != "" {
					name = n
				}
				direct[pkgname.Normalize(pkgname.NPM, name)] = true
			}
		}
	}

	var deps []Dependency
	var skipped []Skipped
	for _, p := range root.list("packages") {
		source := fmt.Sprintf("%s:%d", path, p.line)
		name, version, ok := pnpmPackageKey(p.key, major)
		if n := p.child("name"); n != nil && n.value != "" {
			name = n.value // non-registry entries in 5.x and 6.0 name themselves
		}
		if v := p.child("version"); !ok && v != nil && version == "" {
			version = v.value
		}
		if reason := pnpmNonRegistry(p, ok); reason != "" {
			skipped = append(skipped, Skipped{Value: p.key, Source: source, Reason: reason})
			continue
		}
		d, err := newDependency(pkgname.NPM, name, version, source, direct[pkgname.Normalize(pkgname.NPM, name)])
		if err != nil {
			skipped = append(skipped, Skipped{Value: p.key, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, d)
	}
	return deps, skipped, nil
}

// pnpmPackageKey reads a packages: key. ok is false when the key is not a registry
// package (a Git, URL or local-folder entry).
func pnpmPackageKey(key string, major int) (name, version string, ok bool) {
	k := key
	if major < 9 {
		var slash bool
		k, slash = strings.CutPrefix(k, "/")
		if !slash {
			return "", "", false // 5.x and 6.0 write non-registry keys without the slash
		}
	}
	if i := strings.IndexByte(k, '('); i >= 0 {
		k = k[:i] // peer-dependency suffix
	}
	if major == 5 {
		parts := strings.Split(k, "/")
		n := 1
		if strings.HasPrefix(k, "@") {
			n = 2
		}
		if len(parts) != n+1 {
			return "", "", false
		}
		name, version = strings.Join(parts[:n], "/"), parts[n]
		if i := strings.IndexByte(version, '_'); i >= 0 {
			version = version[:i] // peer-dependency suffix
		}
	} else {
		name, version = splitNPMSpecifier(k)
	}
	if version == "" || version[0] < '0' || version[0] > '9' {
		return name, version, false // e.g. name@https://…, name@file:…
	}
	return name, version, true
}

// pnpmNonRegistry explains why a packages: entry is not from the npm registry, or "".
func pnpmNonRegistry(p *lnode, registryKey bool) string {
	res := strings.ToLower(p.get("resolution"))
	switch {
	case strings.Contains(res, "type: git"):
		return "Git dependency"
	case strings.Contains(res, "directory:"):
		return "local path"
	case registryKey:
		return ""
	case strings.Contains(res, "tarball:"):
		if strings.Contains(res, "codeload.github.com") || strings.Contains(res, "gitlab.com") {
			return "Git dependency"
		}
		return "tarball URL"
	}
	_, ref := splitNPMSpecifier(strings.TrimPrefix(p.key, "/"))
	if r := nonRegistrySpec(ref); r != "" {
		return r
	}
	return "not from the npm registry"
}

// pnpmAlias reads an aliased dependency version ("bar@1.2.0" in 9.0, "/bar@1.2.0" or
// "/bar/1.2.0" in older files) and returns the real package name, or "".
func pnpmAlias(version string) (string, string) {
	v := strings.TrimPrefix(version, "/")
	if v == "" || (v[0] >= '0' && v[0] <= '9') {
		return "", ""
	}
	if i := strings.IndexByte(v, '('); i >= 0 {
		v = v[:i]
	}
	if name, rest := splitNPMSpecifier(v); rest != "" {
		return name, rest
	}
	if i := strings.LastIndexByte(v, '/'); i > 0 {
		return v[:i], v[i+1:] // 5.x: /bar/1.2.0
	}
	return "", ""
}
