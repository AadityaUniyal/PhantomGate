package manifest

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// PEP 508: name, optional [extras], then version specifiers / URL / markers.
var (
	pep508Name  = regexp.MustCompile(`^([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(\[[^\]]*\])?\s*(.*)$`)
	exactPin    = regexp.MustCompile(`(?:^|[,\s(])==\s*([A-Za-z0-9][A-Za-z0-9.+!_-]*)\s*(?:[,;)]|$)`)
	optionSplit = regexp.MustCompile(`^(-[A-Za-z]|--[A-Za-z-]+)(?:\s*=\s*|\s+)?(.*)$`)
)

func parseRequirementsFile(path string, seen map[string]bool, depth int) ([]Dependency, []Skipped, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, nil, err
	}
	if seen[abs] {
		return nil, nil, nil // include cycle
	}
	if depth > maxIncludeHops {
		return nil, nil, fmt.Errorf("%s: -r includes nested more than %d levels", path, maxIncludeHops)
	}
	seen[abs] = true

	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}

	var deps []Dependency
	var skipped []Skipped
	for _, ll := range logicalLines(string(data)) {
		line := stripRequirementComment(ll.text)
		if line == "" {
			continue
		}
		source := fmt.Sprintf("%s:%d", path, ll.number)

		if strings.HasPrefix(line, "-") {
			m := optionSplit.FindStringSubmatch(line)
			if m == nil {
				continue
			}
			opt, arg := m[1], strings.TrimSpace(m[2])
			switch opt {
			case "-r", "--requirement":
				inc := arg
				if !filepath.IsAbs(inc) {
					inc = filepath.Join(filepath.Dir(path), inc)
				}
				d, s, err := parseRequirementsFile(inc, seen, depth+1)
				if err != nil {
					return nil, nil, fmt.Errorf("%s: %w", source, err)
				}
				deps, skipped = append(deps, d...), append(skipped, s...)
			case "-e", "--editable":
				skipped = append(skipped, Skipped{Value: arg, Source: source, Reason: "editable install (local path or VCS)"})
			}
			// Other options (-c, --index-url, --hash, ...) don't name packages.
			continue
		}

		dep, skip, ok := parseRequirement(line, source, true)
		switch {
		case ok:
			deps = append(deps, dep)
		case skip != nil:
			skipped = append(skipped, *skip)
		}
	}
	return deps, skipped, nil
}

// parseRequirement interprets one PEP 508 requirement string (also used for pyproject.toml).
func parseRequirement(req, source string, direct bool) (Dependency, *Skipped, bool) {
	req = strings.TrimSpace(req)
	// Drop per-requirement options such as --hash=sha256:...
	if i := strings.Index(req, " --"); i >= 0 {
		req = strings.TrimSpace(req[:i])
	}
	if req == "" {
		return Dependency{}, nil, false
	}
	if looksLikePathOrURL(req) {
		return Dependency{}, &Skipped{Value: req, Source: source, Reason: "local path or direct URL"}, false
	}

	m := pep508Name.FindStringSubmatch(req)
	if m == nil {
		return Dependency{}, &Skipped{Value: req, Source: source, Reason: "unrecognised requirement"}, false
	}
	name, rest := m[1], strings.TrimSpace(m[3])
	if strings.HasPrefix(rest, "@") {
		return Dependency{}, &Skipped{Value: req, Source: source, Reason: "direct URL reference (not from PyPI)"}, false
	}
	spec := rest
	if i := strings.Index(spec, ";"); i >= 0 {
		spec = spec[:i] // environment markers
	}
	version := ""
	if pin := exactPin.FindStringSubmatch(spec); pin != nil && !strings.Contains(pin[1], "*") {
		version = pin[1]
	}
	dep, err := newDependency(pkgname.PyPI, name, version, source, direct)
	if err != nil {
		return Dependency{}, &Skipped{Value: req, Source: source, Reason: err.Error()}, false
	}
	return dep, nil, true
}

func looksLikePathOrURL(s string) bool {
	l := strings.ToLower(s)
	return strings.Contains(l, "://") || strings.HasPrefix(l, ".") || strings.HasPrefix(l, "/") ||
		strings.HasPrefix(l, "~") || strings.HasSuffix(l, ".whl") || strings.HasSuffix(l, ".tar.gz") ||
		strings.HasSuffix(l, ".zip") || (len(l) > 2 && l[1] == ':' && (l[2] == '\\' || l[2] == '/'))
}

type logicalLine struct {
	number int
	text   string
}

// logicalLines joins backslash-continued lines, keeping the first physical line number.
func logicalLines(content string) []logicalLine {
	physical := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	var out []logicalLine
	var buf strings.Builder
	start := 0
	for i, l := range physical {
		if buf.Len() == 0 {
			start = i + 1
		}
		if strings.HasSuffix(l, "\\") {
			buf.WriteString(strings.TrimSuffix(l, "\\"))
			buf.WriteString(" ")
			continue
		}
		buf.WriteString(l)
		out = append(out, logicalLine{number: start, text: buf.String()})
		buf.Reset()
	}
	if buf.Len() > 0 {
		out = append(out, logicalLine{number: start, text: buf.String()})
	}
	return out
}

// stripRequirementComment removes "# ..." comments. As in pip, '#' starts a comment only at
// the start of a line or after whitespace, so URL fragments like "#egg=" survive.
func stripRequirementComment(line string) string {
	for i := 0; i < len(line); i++ {
		if line[i] == '#' && (i == 0 || line[i-1] == ' ' || line[i-1] == '\t') {
			line = line[:i]
			break
		}
	}
	return strings.TrimSpace(line)
}
