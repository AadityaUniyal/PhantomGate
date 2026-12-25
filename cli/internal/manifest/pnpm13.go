package manifest

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// lockfileVersion 13.0 (pnpm 11 and later) is JSON with trailing commas:
//
//	"projects": { ".": { "devDependencies": { "eslint": "catalog:" } } },
//	"packages": { "eslint@10.17.0": { "integrity": "sha512-…", … },
//	              "node@tool:26.15.1": { "resolution": { "type": "variations", … } } }
//
// Workspaces are under projects (importers in YAML lockfiles), and a dependency can name
// a version catalog in settings.catalogs. Registry packages have a plain version and no
// resolution object; anything else is listed as not checked.

type pnpmJSONLock struct {
	LockfileVersion string `json:"lockfileVersion"`
	Settings        struct {
		Catalogs map[string]map[string]json.RawMessage `json:"catalogs"`
	} `json:"settings"`
	Projects map[string]map[string]json.RawMessage `json:"projects"`
	Packages map[string]struct {
		Resolution map[string]any `json:"resolution"`
	} `json:"packages"`
}

func pnpmJSON(path, text string) ([]Dependency, []Skipped, error) {
	var lf pnpmJSONLock
	if err := json.Unmarshal([]byte(stripTrailingCommas(text)), &lf); err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}
	major, err := strconv.Atoi(strings.SplitN(lf.LockfileVersion, ".", 2)[0])
	if err != nil || major != 13 {
		return nil, nil, fmt.Errorf("%s: unsupported lockfileVersion %q (supported: 5.x, 6.0, 9.0, 13.0)", path, lf.LockfileVersion)
	}

	direct := map[string]bool{}
	for _, project := range lf.Projects {
		for _, section := range pnpmDepSections {
			var specs map[string]json.RawMessage
			if raw, ok := project[section]; !ok || json.Unmarshal(raw, &specs) != nil {
				continue
			}
			for name, raw := range specs {
				spec := specOrVersion(raw)
				if catalog, ok := strings.CutPrefix(spec, "catalog:"); ok {
					spec = lf.catalogVersion(catalog, name)
				}
				switch {
				case strings.HasPrefix(spec, "workspace:"), strings.HasPrefix(spec, "link:"),
					strings.HasPrefix(spec, "file:"), strings.HasPrefix(spec, "tool:"):
					continue // local code or a runtime, not a registry package
				}
				if real, ok := strings.CutPrefix(spec, "npm:"); ok {
					name, _ = splitNPMSpecifier(real) // alias
				}
				direct[pkgname.Normalize(pkgname.NPM, name)] = true
			}
		}
	}

	keys := make([]string, 0, len(lf.Packages))
	for k := range lf.Packages {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	data := []byte(text)
	var deps []Dependency
	var skipped []Skipped
	for _, key := range keys {
		source := path
		if line := jsonKeyLine(data, "packages", key); line > 0 {
			source = fmt.Sprintf("%s:%d", path, line)
		}
		k := key
		if i := strings.IndexByte(k, '('); i >= 0 {
			k = k[:i] // peer-dependency suffix
		}
		name, version := splitNPMSpecifier(k)
		if reason := pnpmJSONNonRegistry(version, lf.Packages[key].Resolution); reason != "" {
			skipped = append(skipped, Skipped{Value: key, Source: source, Reason: reason})
			continue
		}
		d, err := newDependency(pkgname.NPM, name, version, source, direct[pkgname.Normalize(pkgname.NPM, name)])
		if err != nil {
			skipped = append(skipped, Skipped{Value: key, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, d)
	}
	return deps, skipped, nil
}

// catalogVersion resolves "catalog:" or "catalog:<name>" to the catalog's entry for a
// package: a plain string, or {specifier, version}.
func (lf *pnpmJSONLock) catalogVersion(catalog, pkg string) string {
	if catalog == "" {
		catalog = "default"
	}
	raw, ok := lf.Settings.Catalogs[catalog][pkg]
	if !ok {
		return ""
	}
	return specOrVersion(raw)
}

// specOrVersion reads a dependency entry that is either a string or {specifier, version}.
// The specifier wins when it names a protocol (catalog:, workspace:, npm: alias).
func specOrVersion(raw json.RawMessage) string {
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var entry struct {
		Specifier string `json:"specifier"`
		Version   string `json:"version"`
	}
	if json.Unmarshal(raw, &entry) != nil {
		return ""
	}
	for _, p := range []string{"catalog:", "workspace:", "npm:", "link:", "file:", "tool:"} {
		if strings.HasPrefix(entry.Specifier, p) {
			return entry.Specifier
		}
	}
	return entry.Version
}

// pnpmJSONNonRegistry explains why a 13.0 packages entry is not from the npm registry, or "".
func pnpmJSONNonRegistry(version string, res map[string]any) string {
	typ, _ := res["type"].(string)
	tarball, _ := res["tarball"].(string)
	switch {
	case typ == "git":
		return "Git dependency"
	case typ == "directory":
		return "local path"
	case typ == "variations", typ == "binary", strings.HasPrefix(version, "tool:"), strings.HasPrefix(version, "runtime:"):
		return "runtime download (not from the npm registry)"
	case tarball != "":
		if strings.Contains(tarball, "codeload.github.com") || strings.Contains(tarball, "gitlab.com") {
			return "Git dependency"
		}
		return "tarball URL"
	case typ != "":
		return "not from the npm registry (" + typ + ")"
	case version != "" && version[0] >= '0' && version[0] <= '9':
		return ""
	}
	if r := nonRegistrySpec(version); r != "" {
		return r
	}
	return "not from the npm registry"
}

// stripTrailingCommas removes commas that directly precede a closing } or ], outside
// strings, so JSON with trailing commas can be read with encoding/json.
func stripTrailingCommas(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	inString, escaped := false, false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inString {
			b.WriteByte(c)
			switch {
			case escaped:
				escaped = false
			case c == '\\':
				escaped = true
			case c == '"':
				inString = false
			}
			continue
		}
		if c == '"' {
			inString = true
		}
		if c == ',' {
			j := i + 1
			for j < len(s) && (s[j] == ' ' || s[j] == '\t' || s[j] == '\n' || s[j] == '\r') {
				j++
			}
			if j < len(s) && (s[j] == '}' || s[j] == ']') {
				continue
			}
		}
		b.WriteByte(c)
	}
	return b.String()
}
