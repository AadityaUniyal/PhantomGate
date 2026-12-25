package manifest

import (
	"fmt"
	"strings"
)

// yarn.lock and pnpm-lock.yaml are read with a small indentation-tree reader instead of a
// YAML dependency. Both files are machine-written block mappings: one key per line, nesting
// by indentation, scalar values, and short flow mappings such as {integrity: sha512-…}
// that are kept as raw text. That is all this reader understands; anything else (tabs,
// a line that is not "key: value") is an error with a line number, never a guess.

type lnode struct {
	key   string
	value string
	line  int
	kids  []*lnode
}

func (n *lnode) child(key string) *lnode {
	if n == nil {
		return nil
	}
	for _, k := range n.kids {
		if k.key == key {
			return k
		}
	}
	return nil
}

// get returns a child's value, or "" when there is no such child.
func (n *lnode) get(key string) string {
	if c := n.child(key); c != nil {
		return c.value
	}
	return ""
}

// list returns a child's children, or nil when there is no such child.
func (n *lnode) list(key string) []*lnode {
	if c := n.child(key); c != nil {
		return c.kids
	}
	return nil
}

// splitFunc turns one trimmed line into a key and value.
type splitFunc func(line string) (key, value string, err error)

func parseIndentTree(src string, split splitFunc) (*lnode, error) {
	root := &lnode{}
	type frame struct {
		indent int
		node   *lnode
	}
	stack := []frame{{-1, root}}
	for i, raw := range strings.Split(strings.TrimPrefix(src, "\ufeff"), "\n") {
		lineNo := i + 1
		raw = strings.TrimRight(raw, "\r")
		trimmed := strings.TrimLeft(raw, " ")
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		if raw == "---" {
			continue // YAML document start, which pnpm 9 writes on the first line
		}
		if strings.HasPrefix(trimmed, "\t") {
			return nil, fmt.Errorf("line %d: tab indentation is not supported", lineNo)
		}
		indent := len(raw) - len(trimmed)
		key, value, err := split(strings.TrimRight(trimmed, " "))
		if err != nil {
			return nil, fmt.Errorf("line %d: %v", lineNo, err)
		}
		for stack[len(stack)-1].indent >= indent {
			stack = stack[:len(stack)-1]
		}
		parent := stack[len(stack)-1].node
		n := &lnode{key: key, value: value, line: lineNo}
		parent.kids = append(parent.kids, n)
		stack = append(stack, frame{indent, n})
	}
	return root, nil
}

// splitYAML reads "key: value", "key:" and "- item" lines, with plain, 'single' or
// "double" quoted keys and values.
func splitYAML(line string) (string, string, error) {
	if line == "-" || strings.HasPrefix(line, "- ") {
		return "-", unquoteYAML(strings.TrimSpace(strings.TrimPrefix(line, "-"))), nil
	}
	var key, rest string
	if line[0] == '"' || line[0] == '\'' {
		k, n, err := readQuoted(line)
		if err != nil {
			return "", "", err
		}
		key, rest = k, line[n:]
		if !strings.HasPrefix(rest, ":") {
			return "", "", fmt.Errorf("expected ':' after quoted key")
		}
		rest = rest[1:]
	} else {
		i := strings.Index(line, ": ")
		switch {
		case i >= 0:
			key, rest = line[:i], line[i+1:]
		case strings.HasSuffix(line, ":"):
			key = line[:len(line)-1]
		default:
			return "", "", fmt.Errorf("expected 'key: value'")
		}
	}
	return key, unquoteYAML(strings.TrimSpace(rest)), nil
}

// unquoteYAML strips quotes from a scalar, or a trailing comment from a plain one.
func unquoteYAML(v string) string {
	if v == "" {
		return v
	}
	if v[0] == '"' || v[0] == '\'' {
		if s, _, err := readQuoted(v); err == nil {
			return s
		}
		return v
	}
	if i := strings.Index(v, " #"); i >= 0 {
		v = strings.TrimSpace(v[:i])
	}
	return v
}

// readQuoted reads a quoted string at the start of s and returns it with the number of
// bytes consumed. Single quotes escape by doubling; double quotes use backslashes.
func readQuoted(s string) (string, int, error) {
	q := s[0]
	var b strings.Builder
	for i := 1; i < len(s); i++ {
		c := s[i]
		switch {
		case q == '\'' && c == '\'':
			if i+1 < len(s) && s[i+1] == '\'' {
				b.WriteByte('\'')
				i++
				continue
			}
			return b.String(), i + 1, nil
		case q == '"' && c == '\\' && i+1 < len(s):
			i++
			b.WriteByte(s[i])
		case q == '"' && c == '"':
			return b.String(), i + 1, nil
		default:
			b.WriteByte(c)
		}
	}
	return "", 0, fmt.Errorf("unterminated quoted string")
}

// splitNPMSpecifier splits "name@range" or "@scope/name@range" at the first @ after the
// name, so aliases such as "foo@npm:bar@^1" keep their whole range.
func splitNPMSpecifier(s string) (name, rest string) {
	if len(s) > 1 {
		if at := strings.IndexByte(s[1:], '@'); at >= 0 {
			return s[:at+1], s[at+2:]
		}
	}
	return s, ""
}
