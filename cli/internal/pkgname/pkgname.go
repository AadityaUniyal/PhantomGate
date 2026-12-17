// Package pkgname parses and normalizes package identifiers such as
// "pypi:Foo_Bar@1.2.0" or "npm:@scope/name".
//
// Normalization matches what each registry treats as the same package, so a
// verdict for "Foo_Bar" is found when someone asks about "foo-bar". The hash
// produced by Hash is identical to name_sha256 in the database schema.
package pkgname

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// Ecosystem identifies a package registry.
type Ecosystem string

const (
	PyPI Ecosystem = "pypi"
	NPM  Ecosystem = "npm"
)

// Spec is a parsed package reference.
type Spec struct {
	Ecosystem Ecosystem
	Name      string // as written by the user
	Version   string // optional exact version
}

var (
	// PEP 508 / core metadata: ASCII letters, digits, '.', '_', '-'; must start and end alphanumeric.
	pypiName = regexp.MustCompile(`^([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9])$`)
	pypiSep  = regexp.MustCompile(`[-_.]+`)

	// npm: optional @scope/, URL-safe characters, no leading '.' or '_'.
	npmName = regexp.MustCompile(`^(@[a-z0-9-~][a-z0-9-._~]*/)?[a-z0-9-~][a-z0-9-._~]*$`)
)

// ErrInvalid is returned for malformed package references.
var ErrInvalid = errors.New("invalid package reference")

// Parse reads "<ecosystem>:<name>[@<version>]".
func Parse(ref string) (Spec, error) {
	ecoPart, rest, ok := strings.Cut(strings.TrimSpace(ref), ":")
	if !ok {
		return Spec{}, fmt.Errorf("%w: %q (expected <ecosystem>:<name>, e.g. pypi:requests)", ErrInvalid, ref)
	}
	eco, err := ParseEcosystem(ecoPart)
	if err != nil {
		return Spec{}, err
	}

	name, version := rest, ""
	// npm scoped names start with '@', so look for the version separator after it.
	if at := strings.LastIndex(rest, "@"); at > 0 {
		name, version = rest[:at], rest[at+1:]
		if version == "" {
			return Spec{}, fmt.Errorf("%w: empty version in %q", ErrInvalid, ref)
		}
	}

	s := Spec{Ecosystem: eco, Name: name, Version: version}
	if err := s.Validate(); err != nil {
		return Spec{}, err
	}
	return s, nil
}

// ParseEcosystem accepts "pypi"/"pip" and "npm" (case-insensitive).
func ParseEcosystem(s string) (Ecosystem, error) {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "pypi", "pip":
		return PyPI, nil
	case "npm":
		return NPM, nil
	}
	return "", fmt.Errorf("%w: unknown ecosystem %q (supported: pypi, npm)", ErrInvalid, s)
}

// Validate checks the name against the ecosystem's naming rules.
func (s Spec) Validate() error {
	switch s.Ecosystem {
	case PyPI:
		if !pypiName.MatchString(s.Name) {
			return fmt.Errorf("%w: %q is not a valid PyPI name", ErrInvalid, s.Name)
		}
	case NPM:
		if len(s.Name) > 214 || !npmName.MatchString(strings.ToLower(s.Name)) {
			return fmt.Errorf("%w: %q is not a valid npm name", ErrInvalid, s.Name)
		}
	default:
		return fmt.Errorf("%w: unknown ecosystem %q", ErrInvalid, s.Ecosystem)
	}
	return nil
}

// Normalized returns the canonical name used for lookups.
func (s Spec) Normalized() string { return Normalize(s.Ecosystem, s.Name) }

// Normalize applies PEP 503 for PyPI and lower-casing for npm.
// It must stay in sync with public.normalize_package_name in the database.
func Normalize(eco Ecosystem, name string) string {
	if eco == PyPI {
		return pypiSep.ReplaceAllString(strings.ToLower(name), "-")
	}
	return strings.ToLower(name)
}

// Hash returns hex(sha256("<ecosystem>:<normalized name>")).
func (s Spec) Hash() string {
	sum := sha256.Sum256([]byte(string(s.Ecosystem) + ":" + s.Normalized()))
	return hex.EncodeToString(sum[:])
}

// String renders the spec back in reference form.
func (s Spec) String() string {
	if s.Version != "" {
		return fmt.Sprintf("%s:%s@%s", s.Ecosystem, s.Name, s.Version)
	}
	return fmt.Sprintf("%s:%s", s.Ecosystem, s.Name)
}
