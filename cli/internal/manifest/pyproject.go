package manifest

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
)

// pyproject.toml is read with a small TOML subset parser instead of a dependency.
// It understands tables, array tables, dotted and quoted keys, basic/literal/multi-line
// strings, arrays and inline tables — everything dependency declarations use. Values it
// does not need (numbers, dates, booleans) are kept as raw text. Anything malformed is an
// error with a line number, never a silent skip.

type tomlKind int

const (
	tomlString tomlKind = iota
	tomlArray
	tomlTable
	tomlOther
)

type tomlValue struct {
	kind  tomlKind
	str   string // tomlString, or raw text for tomlOther
	arr   []tomlValue
	table map[string]tomlValue
	line  int
}

type tomlEntry struct {
	path  []string // table path + key
	value tomlValue
	line  int
}

type tomlParser struct {
	src  string
	pos  int
	line int
}

func (p *tomlParser) errorf(format string, args ...any) error {
	return fmt.Errorf("line %d: %s", p.line, fmt.Sprintf(format, args...))
}

func (p *tomlParser) eof() bool { return p.pos >= len(p.src) }

func (p *tomlParser) peek() byte {
	if p.eof() {
		return 0
	}
	return p.src[p.pos]
}

func (p *tomlParser) advance() {
	if p.src[p.pos] == '\n' {
		p.line++
	}
	p.pos++
}

// skipSpace skips spaces and tabs; with newlines it also skips line breaks and comments.
func (p *tomlParser) skipSpace(newlines bool) {
	for !p.eof() {
		switch c := p.peek(); {
		case c == ' ' || c == '\t' || c == '\r':
			p.advance()
		case c == '#':
			for !p.eof() && p.peek() != '\n' {
				p.advance()
			}
		case c == '\n' && newlines:
			p.advance()
		default:
			return
		}
	}
}

func parseTOML(src string) ([]tomlEntry, error) {
	p := &tomlParser{src: strings.TrimPrefix(src, "\ufeff"), line: 1}
	var entries []tomlEntry
	var table []string
	for {
		p.skipSpace(true)
		if p.eof() {
			return entries, nil
		}
		if p.peek() == '[' {
			p.advance()
			array := p.peek() == '['
			if array {
				p.advance()
			}
			p.skipSpace(false)
			key, err := p.parseKey()
			if err != nil {
				return nil, err
			}
			p.skipSpace(false)
			closing := "]"
			if array {
				closing = "]]"
			}
			if !strings.HasPrefix(p.src[p.pos:], closing) {
				return nil, p.errorf("expected %q to close table header", closing)
			}
			p.pos += len(closing)
			table = key
		} else {
			line := p.line
			key, err := p.parseKey()
			if err != nil {
				return nil, err
			}
			p.skipSpace(false)
			if p.peek() != '=' {
				return nil, p.errorf("expected '=' after key %q", strings.Join(key, "."))
			}
			p.advance()
			p.skipSpace(false)
			v, err := p.parseValue()
			if err != nil {
				return nil, err
			}
			path := append(append([]string{}, table...), key...)
			entries = append(entries, tomlEntry{path: path, value: v, line: line})
		}
		p.skipSpace(false)
		if !p.eof() && p.peek() != '\n' {
			return nil, p.errorf("unexpected %q after statement", p.peek())
		}
	}
}

// parseKey reads a dotted key of bare or quoted segments.
func (p *tomlParser) parseKey() ([]string, error) {
	var parts []string
	for {
		p.skipSpace(false)
		switch c := p.peek(); {
		case c == '"' || c == '\'':
			v, err := p.parseValue()
			if err != nil {
				return nil, err
			}
			parts = append(parts, v.str)
		case isBareKeyChar(c):
			start := p.pos
			for !p.eof() && isBareKeyChar(p.peek()) {
				p.pos++
			}
			parts = append(parts, p.src[start:p.pos])
		default:
			return nil, p.errorf("invalid key")
		}
		p.skipSpace(false)
		if p.peek() != '.' {
			return parts, nil
		}
		p.advance()
	}
}

func isBareKeyChar(c byte) bool {
	return c == '-' || c == '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
}

func (p *tomlParser) parseValue() (tomlValue, error) {
	line := p.line
	rest := p.src[p.pos:]
	switch {
	case strings.HasPrefix(rest, `"""`), strings.HasPrefix(rest, `'''`):
		delim := rest[:3]
		p.pos += 3
		if p.peek() == '\r' {
			p.advance()
		}
		if p.peek() == '\n' { // a newline right after the opening delimiter is trimmed
			p.advance()
		}
		start := p.pos
		for {
			if p.eof() {
				return tomlValue{}, fmt.Errorf("line %d: unterminated multi-line string", line)
			}
			if delim == `"""` && p.peek() == '\\' {
				p.advance()
				if !p.eof() {
					p.advance()
				}
				continue
			}
			if strings.HasPrefix(p.src[p.pos:], delim) {
				// Up to two quotes may sit right before the closing delimiter.
				for strings.HasPrefix(p.src[p.pos+1:], delim) {
					p.pos++
				}
				s := p.src[start:p.pos]
				p.pos += 3
				return tomlValue{kind: tomlString, str: s, line: line}, nil
			}
			p.advance()
		}
	case strings.HasPrefix(rest, `"`):
		p.advance()
		start := p.pos
		for {
			if p.eof() || p.peek() == '\n' {
				return tomlValue{}, fmt.Errorf("line %d: unterminated string", line)
			}
			c := p.peek()
			if c == '\\' {
				p.pos += 2
				continue
			}
			if c == '"' {
				raw := p.src[start:p.pos]
				p.advance()
				s, err := strconv.Unquote(`"` + raw + `"`)
				if err != nil {
					s = raw // TOML escapes are a superset in places; keep the raw text
				}
				return tomlValue{kind: tomlString, str: s, line: line}, nil
			}
			p.pos++
		}
	case strings.HasPrefix(rest, `'`):
		p.advance()
		start := p.pos
		for {
			if p.eof() || p.peek() == '\n' {
				return tomlValue{}, fmt.Errorf("line %d: unterminated string", line)
			}
			if p.peek() == '\'' {
				s := p.src[start:p.pos]
				p.advance()
				return tomlValue{kind: tomlString, str: s, line: line}, nil
			}
			p.pos++
		}
	case strings.HasPrefix(rest, "["):
		p.advance()
		v := tomlValue{kind: tomlArray, line: line}
		for {
			p.skipSpace(true)
			if p.eof() {
				return tomlValue{}, fmt.Errorf("line %d: unterminated array", line)
			}
			if p.peek() == ']' {
				p.advance()
				return v, nil
			}
			elem, err := p.parseValue()
			if err != nil {
				return tomlValue{}, err
			}
			v.arr = append(v.arr, elem)
			p.skipSpace(true)
			switch p.peek() {
			case ',':
				p.advance()
			case ']':
			default:
				return tomlValue{}, p.errorf("expected ',' or ']' in array")
			}
		}
	case strings.HasPrefix(rest, "{"):
		p.advance()
		v := tomlValue{kind: tomlTable, table: map[string]tomlValue{}, line: line}
		for {
			p.skipSpace(true) // TOML 1.1 allows newlines in inline tables
			if p.eof() {
				return tomlValue{}, fmt.Errorf("line %d: unterminated inline table", line)
			}
			if p.peek() == '}' {
				p.advance()
				return v, nil
			}
			key, err := p.parseKey()
			if err != nil {
				return tomlValue{}, err
			}
			p.skipSpace(false)
			if p.peek() != '=' {
				return tomlValue{}, p.errorf("expected '=' in inline table")
			}
			p.advance()
			p.skipSpace(false)
			elem, err := p.parseValue()
			if err != nil {
				return tomlValue{}, err
			}
			v.table[strings.Join(key, ".")] = elem
			p.skipSpace(true)
			switch p.peek() {
			case ',':
				p.advance()
			case '}':
			default:
				return tomlValue{}, p.errorf("expected ',' or '}' in inline table")
			}
		}
	default: // number, boolean, date: keep as raw text
		start := p.pos
		for !p.eof() && !strings.ContainsRune(",]}\n#", rune(p.peek())) {
			p.pos++
		}
		raw := strings.TrimSpace(p.src[start:p.pos])
		if raw == "" {
			return tomlValue{}, p.errorf("missing value")
		}
		return tomlValue{kind: tomlOther, str: raw, line: line}, nil
	}
}

func parsePyProjectFile(path string) ([]Dependency, []Skipped, error) {
	data, err := readFile(path)
	if err != nil {
		return nil, nil, err
	}
	entries, err := parseTOML(string(data))
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", path, err)
	}

	var deps []Dependency
	var skipped []Skipped
	addPEP508 := func(v tomlValue) {
		if v.kind != tomlArray {
			return
		}
		for _, elem := range v.arr {
			if elem.kind != tomlString {
				continue // e.g. {include-group = "test"} in dependency-groups
			}
			dep, skip, ok := parseRequirement(elem.str, fmt.Sprintf("%s:%d", path, elem.line), true)
			switch {
			case ok:
				deps = append(deps, dep)
			case skip != nil:
				skipped = append(skipped, *skip)
			}
		}
	}

	poetry := newPoetryCollector(path)
	uvSources := map[string]string{} // normalized name -> why uv does not fetch it from PyPI
	for _, e := range entries {
		k := e.path
		if len(k) >= 3 && pathHas(k, "tool", "uv", "sources") {
			// [tool.uv.sources] name = {...}, [tool.uv.sources.name] path = ..., or
			// [tool.uv] sources = {name = {...}}
			found := map[string]tomlValue{}
			switch {
			case len(k) == 3 && e.value.kind == tomlTable:
				found = e.value.table
			case len(k) == 4:
				found[k[3]] = e.value
			case len(k) >= 5:
				found[k[3]] = tomlValue{kind: tomlTable, table: map[string]tomlValue{k[4]: e.value}}
			}
			for name, v := range found {
				if reason := uvSourceOverride(v); reason != "" {
					uvSources[pkgname.Normalize(pkgname.PyPI, name)] = reason
				}
			}
			continue
		}
		switch {
		case pathIs(k, "project", "dependencies"),
			pathIs(k, "build-system", "requires"), // installed at build time: just as exposed
			len(k) == 3 && pathHas(k, "project", "optional-dependencies"),
			len(k) == 2 && pathHas(k, "dependency-groups"):
			addPEP508(e.value)
		default:
			poetry.add(k, e)
		}
	}
	d, s := poetry.result()
	deps, skipped = append(deps, d...), append(skipped, s...)
	if len(uvSources) == 0 {
		return deps, skipped, nil
	}
	// [tool.uv.sources] redirects a plain-looking requirement to a path, Git, a URL, a
	// workspace member or another index. Checking it against PyPI would report a local
	// package as an invented name, so it is listed as not checked instead.
	kept := deps[:0]
	for _, dep := range deps {
		if reason, ok := uvSources[dep.Spec.Normalized()]; ok {
			skipped = append(skipped, Skipped{Value: dep.Spec.Name, Source: dep.Source, Reason: reason})
			continue
		}
		kept = append(kept, dep)
	}
	return kept, skipped, nil
}

// uvSourceOverride says why a [tool.uv.sources] entry takes a package from somewhere other
// than PyPI, or "". An array holds conditional sources; any non-PyPI one counts.
func uvSourceOverride(v tomlValue) string {
	if v.kind == tomlArray {
		for _, elem := range v.arr {
			if r := uvSourceOverride(elem); r != "" {
				return r
			}
		}
		return ""
	}
	if v.kind != tomlTable {
		return ""
	}
	has := func(k string) bool { _, ok := v.table[k]; return ok }
	switch {
	case has("path"):
		return "not from PyPI (local path, tool.uv.sources)"
	case has("workspace"):
		return "workspace package (tool.uv.sources)"
	case has("git"):
		return "not from PyPI (Git dependency, tool.uv.sources)"
	case has("url"):
		return "not from PyPI (direct URL, tool.uv.sources)"
	case has("index"):
		return "not from PyPI (named index, tool.uv.sources)"
	}
	return ""
}

func pathIs(p []string, want ...string) bool { return len(p) == len(want) && pathHas(p, want...) }

func pathHas(p []string, prefix ...string) bool {
	if len(p) < len(prefix) {
		return false
	}
	for i := range prefix {
		if p[i] != prefix[i] {
			return false
		}
	}
	return true
}

// Poetry declares dependencies as keys: name = "^1.2" or name = { version = "...", git = "..." },
// or as a sub-table [tool.poetry.dependencies.name].
type poetryDep struct {
	name, version, nonRegistry string
	line                       int
}

type poetryCollector struct {
	path  string
	order []string
	deps  map[string]*poetryDep
}

func newPoetryCollector(path string) *poetryCollector {
	return &poetryCollector{path: path, deps: map[string]*poetryDep{}}
}

// poetrySectionLen returns the length of the dependency-table prefix of k, or 0.
func poetrySectionLen(k []string) int {
	switch {
	case pathHas(k, "tool", "poetry", "dependencies"), pathHas(k, "tool", "poetry", "dev-dependencies"):
		return 3
	case len(k) >= 5 && pathHas(k, "tool", "poetry", "group") && k[4] == "dependencies":
		return 5
	}
	return 0
}

var nonRegistryKeys = []string{"path", "git", "url", "file"}

func (c *poetryCollector) add(k []string, e tomlEntry) {
	n := poetrySectionLen(k)
	if n == 0 || len(k) <= n {
		return
	}
	name := k[n]
	if strings.EqualFold(name, "python") {
		return // the interpreter constraint, not a package
	}
	d, ok := c.deps[name]
	if !ok {
		d = &poetryDep{name: name, line: e.line}
		c.deps[name] = d
		c.order = append(c.order, name)
	}
	if len(k) == n+1 {
		c.absorb(d, e.value)
		return
	}
	// Sub-table form: [tool.poetry.dependencies.name] version = "..."
	c.absorb(d, tomlValue{kind: tomlTable, table: map[string]tomlValue{strings.Join(k[n+1:], "."): e.value}})
}

func (c *poetryCollector) absorb(d *poetryDep, v tomlValue) {
	switch v.kind {
	case tomlString:
		d.version = poetryExactVersion(v.str)
	case tomlTable:
		for _, key := range nonRegistryKeys {
			if src, ok := v.table[key]; ok && d.nonRegistry == "" {
				d.nonRegistry = key + " = " + src.str
			}
		}
		if ver, ok := v.table["version"]; ok && ver.kind == tomlString {
			d.version = poetryExactVersion(ver.str)
		}
	case tomlArray: // multiple-constraint form: a list of tables
		for _, elem := range v.arr {
			c.absorb(d, elem)
		}
		d.version = "" // several constraints: no single pin
	}
}

var poetryPin = regexp.MustCompile(`^(?:==?\s*)?([0-9][A-Za-z0-9.+!_-]*)$`)

// poetryExactVersion returns the version when the constraint pins exactly one ("1.2.3", "==1.2.3").
func poetryExactVersion(constraint string) string {
	if m := poetryPin.FindStringSubmatch(strings.TrimSpace(constraint)); m != nil && !strings.Contains(m[1], "*") {
		return m[1]
	}
	return ""
}

func (c *poetryCollector) result() ([]Dependency, []Skipped) {
	var deps []Dependency
	var skipped []Skipped
	for _, name := range c.order {
		d := c.deps[name]
		source := fmt.Sprintf("%s:%d", c.path, d.line)
		if d.nonRegistry != "" {
			skipped = append(skipped, Skipped{Value: name, Source: source, Reason: "not from PyPI (" + d.nonRegistry + ")"})
			continue
		}
		dep, err := newDependency(pkgname.PyPI, name, d.version, source, true)
		if err != nil {
			skipped = append(skipped, Skipped{Value: name, Source: source, Reason: err.Error()})
			continue
		}
		deps = append(deps, dep)
	}
	return deps, skipped
}
