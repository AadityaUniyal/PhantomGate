package manifest

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

var npmDepSections = []string{"dependencies", "devDependencies", "optionalDependencies", "peerDependencies"}

// exactSemver matches a single pinned version such as 1.2.3, =1.2.3 or v1.2.3-beta.1.
var exactSemver = regexp.MustCompile(`^[=v]?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.+-]+)?)$`)

func parsePackageJSONFile(path string) ([]Dependency, []Skipped, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(data, &doc); err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}

	var deps []Dependency
	var skipped []Skipped
	for _, section := range npmDepSections {
		raw, ok := doc[section]
		if !ok {
			continue
		}
		var specs map[string]string
		if err := json.Unmarshal(raw, &specs); err != nil {
			return nil, nil, fmt.Errorf("%s: %q must map names to version strings: %w", path, section, err)
		}
		names := make([]string, 0, len(specs))
		for n := range specs {
			names = append(names, n)
		}
		sort.Strings(names)
		for _, name := range names {
			source := path
			if line := jsonKeyLine(data, section, name); line > 0 {
				source = fmt.Sprintf("%s:%d", path, line)
			}
			dep, skip := npmDependency(name, specs[name], source, true)
			if skip != nil {
				skipped = append(skipped, *skip)
				continue
			}
			deps = append(deps, dep)
		}
	}
	return deps, skipped, nil
}

// npmDependency interprets a package.json version spec. Aliases ("npm:real@^1") are
// checked under the real name, since that is what gets downloaded.
func npmDependency(name, spec, source string, direct bool) (Dependency, *Skipped) {
	spec = strings.TrimSpace(spec)
	value := name + "@" + spec
	if alias, ok := strings.CutPrefix(spec, "npm:"); ok {
		real, ver := splitNameVersion(alias)
		name, spec = real, ver
	}
	if reason := nonRegistrySpec(spec); reason != "" {
		return Dependency{}, &Skipped{Value: value, Source: source, Reason: reason}
	}
	version := ""
	if m := exactSemver.FindStringSubmatch(spec); m != nil {
		version = m[1]
	}
	dep, err := newDependency(pkgname.NPM, name, version, source, direct)
	if err != nil {
		return Dependency{}, &Skipped{Value: value, Source: source, Reason: err.Error()}
	}
	return dep, nil
}

// splitNameVersion splits "name@ver" or "@scope/name@ver".
func splitNameVersion(s string) (string, string) {
	if at := strings.LastIndex(s, "@"); at > 0 {
		return s[:at], s[at+1:]
	}
	return s, ""
}

// nonRegistrySpec explains why a version spec does not resolve from the npm registry, or "".
func nonRegistrySpec(spec string) string {
	l := strings.ToLower(spec)
	switch {
	case strings.HasPrefix(l, "file:"), strings.HasPrefix(l, "link:"), strings.HasPrefix(l, "portal:"),
		strings.HasPrefix(l, "."), strings.HasPrefix(l, "/"), strings.HasPrefix(l, "~/"):
		return "local path"
	case strings.HasPrefix(l, "workspace:"):
		return "workspace package"
	case strings.HasPrefix(l, "git:"), strings.HasPrefix(l, "git+"), strings.HasPrefix(l, "github:"),
		strings.HasPrefix(l, "gitlab:"), strings.HasPrefix(l, "bitbucket:"), strings.HasPrefix(l, "gist:"):
		return "Git dependency"
	case strings.HasPrefix(l, "http:"), strings.HasPrefix(l, "https:"):
		return "tarball URL"
	case strings.Contains(l, "/"):
		return "Git dependency (owner/repo shorthand)"
	}
	return ""
}

// jsonKeyLine finds the line of "name": after the "section": key, or 0. It is a display aid
// only; the parsed JSON stays the source of truth.
func jsonKeyLine(data []byte, section, name string) int {
	start := bytes.Index(data, []byte(`"`+section+`"`))
	if start < 0 {
		return 0
	}
	key, _ := json.Marshal(name)
	i := bytes.Index(data[start:], key)
	if i < 0 {
		return 0
	}
	return bytes.Count(data[:start+i], []byte("\n")) + 1
}

type lockPackage struct {
	Name                 string            `json:"name"`
	Version              string            `json:"version"`
	Resolved             string            `json:"resolved"`
	Link                 bool              `json:"link"`
	Dependencies         map[string]string `json:"dependencies"`
	DevDependencies      map[string]string `json:"devDependencies"`
	OptionalDependencies map[string]string `json:"optionalDependencies"`
	PeerDependencies     map[string]string `json:"peerDependencies"`
}

type lockDepV1 struct {
	Version      string               `json:"version"`
	Resolved     string               `json:"resolved"`
	Dependencies map[string]lockDepV1 `json:"dependencies"`
}

type lockFile struct {
	LockfileVersion int                    `json:"lockfileVersion"`
	Packages        map[string]lockPackage `json:"packages"`     // v2, v3
	Dependencies    map[string]lockDepV1   `json:"dependencies"` // v1 (and v2 for compatibility)
}

func parsePackageLockFile(path string) ([]Dependency, []Skipped, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}
	var lf lockFile
	if err := json.Unmarshal(data, &lf); err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}
	if len(lf.Packages) > 0 {
		deps, skipped := parseLockPackages(path, lf.Packages)
		return deps, skipped, nil
	}
	if lf.LockfileVersion > 3 {
		return nil, nil, fmt.Errorf("%s: unsupported lockfileVersion %d", path, lf.LockfileVersion)
	}
	var deps []Dependency
	var skipped []Skipped
	walkLockV1(path, lf.Dependencies, &deps, &skipped)
	return deps, skipped, nil
}

// parseLockPackages reads lockfile v2/v3, where keys are install paths such as
// "node_modules/a/node_modules/b". The package name is what follows the last node_modules/.
func parseLockPackages(path string, pkgs map[string]lockPackage) ([]Dependency, []Skipped) {
	direct := map[string]bool{}
	root := pkgs[""]
	for _, m := range []map[string]string{root.Dependencies, root.DevDependencies, root.OptionalDependencies, root.PeerDependencies} {
		for n := range m {
			direct[n] = true
		}
	}

	keys := make([]string, 0, len(pkgs))
	for k := range pkgs {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var deps []Dependency
	var skipped []Skipped
	seen := map[string]bool{}
	for _, key := range keys {
		const marker = "node_modules/"
		i := strings.LastIndex(key, marker)
		if i < 0 {
			continue // the root project or a workspace folder: local code, not a download
		}
		installName := key[i+len(marker):]
		p := pkgs[key]
		if p.Link {
			continue // symlink to a workspace folder
		}
		name := installName
		if p.Name != "" {
			name = p.Name // alias: installed under one name, downloaded as another
		}
		isDirect := direct[installName] && i == 0
		source := path
		if reason := lockNonRegistry(p.Version, p.Resolved); reason != "" {
			if !seen["skip:"+name] {
				seen["skip:"+name] = true
				skipped = append(skipped, Skipped{Value: name + "@" + p.Version, Source: source, Reason: reason})
			}
			continue
		}
		if seen[name] {
			continue
		}
		seen[name] = true
		dep, skip := npmDependency(name, p.Version, source, isDirect)
		if skip != nil {
			skipped = append(skipped, *skip)
			continue
		}
		deps = append(deps, dep)
	}
	return deps, skipped
}

func walkLockV1(path string, m map[string]lockDepV1, deps *[]Dependency, skipped *[]Skipped) {
	names := make([]string, 0, len(m))
	for n := range m {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, name := range names {
		d := m[name]
		if reason := lockNonRegistry(d.Version, d.Resolved); reason != "" {
			*skipped = append(*skipped, Skipped{Value: name + "@" + d.Version, Source: path, Reason: reason})
		} else if dep, skip := npmDependency(name, d.Version, path, false); skip != nil {
			*skipped = append(*skipped, *skip)
		} else {
			*deps = append(*deps, dep)
		}
		walkLockV1(path, d.Dependencies, deps, skipped)
	}
}

// lockNonRegistry reports why a locked package did not come from a registry, or "".
func lockNonRegistry(version, resolved string) string {
	r := strings.ToLower(resolved)
	switch {
	case strings.HasPrefix(r, "file:"), strings.HasPrefix(r, "git"), strings.HasPrefix(r, "github:"):
		return nonRegistrySpec(r)
	case strings.HasPrefix(version, "npm:"):
		return "" // alias, handled by npmDependency
	}
	return nonRegistrySpec(version)
}
