package pkgname

import (
	"errors"
	"testing"
)

func TestParse(t *testing.T) {
	tests := []struct {
		in      string
		want    Spec
		wantErr bool
	}{
		{in: "pypi:requests", want: Spec{PyPI, "requests", ""}},
		{in: "PyPI:Foo_Bar@1.2.0", want: Spec{PyPI, "Foo_Bar", "1.2.0"}},
		{in: "pip:numpy", want: Spec{PyPI, "numpy", ""}},
		{in: "npm:left-pad", want: Spec{NPM, "left-pad", ""}},
		{in: "npm:@types/node", want: Spec{NPM, "@types/node", ""}},
		{in: "npm:@types/node@22.1.0", want: Spec{NPM, "@types/node", "22.1.0"}},
		{in: " npm:react@19.0.0 ", want: Spec{NPM, "react", "19.0.0"}},

		{in: "requests", wantErr: true},       // no ecosystem
		{in: "cargo:serde", wantErr: true},    // unsupported ecosystem
		{in: "pypi:", wantErr: true},          // empty name
		{in: "pypi:-leading", wantErr: true},  // must start alphanumeric
		{in: "pypi:bad name", wantErr: true},  // space
		{in: "pypi:requests@", wantErr: true}, // empty version
		{in: "npm:.hidden", wantErr: true},    // leading dot
		{in: "npm:_private", wantErr: true},   // leading underscore
		{in: "npm:@scope", wantErr: true},     // scope without name
		{in: "npm:a/b", wantErr: true},        // slash without scope
	}
	for _, tt := range tests {
		got, err := Parse(tt.in)
		if tt.wantErr {
			if err == nil {
				t.Errorf("Parse(%q) = %+v, want error", tt.in, got)
			} else if !errors.Is(err, ErrInvalid) {
				t.Errorf("Parse(%q) error %v does not wrap ErrInvalid", tt.in, err)
			}
			continue
		}
		if err != nil {
			t.Errorf("Parse(%q) unexpected error: %v", tt.in, err)
			continue
		}
		if got != tt.want {
			t.Errorf("Parse(%q) = %+v, want %+v", tt.in, got, tt.want)
		}
	}
}

func TestNormalize(t *testing.T) {
	tests := []struct {
		eco  Ecosystem
		in   string
		want string
	}{
		// PEP 503 examples
		{PyPI, "Friendly-Bard", "friendly-bard"},
		{PyPI, "Friendly.Bard", "friendly-bard"},
		{PyPI, "friendly_bard", "friendly-bard"},
		{PyPI, "FRIENDLY-._BARD", "friendly-bard"},
		{PyPI, "Foo_Bar.baz", "foo-bar-baz"},
		{NPM, "Left-Pad", "left-pad"},
		{NPM, "@Types/Node", "@types/node"},
		{NPM, "lodash.merge", "lodash.merge"}, // npm keeps dots
	}
	for _, tt := range tests {
		if got := Normalize(tt.eco, tt.in); got != tt.want {
			t.Errorf("Normalize(%s, %q) = %q, want %q", tt.eco, tt.in, got, tt.want)
		}
	}
}

// The database computes sha256("<ecosystem>:<normalized name>") in
// public.set_package_identity. This fixed value guards against the two drifting.
func TestHashMatchesDatabase(t *testing.T) {
	const want = "d1e830501ea16826e144f213c7da5067c4725ed1e33bf22d0330a003c37ccfde" // sha256("pypi:foo-bar-baz")
	for _, name := range []string{"Foo_Bar.baz", "foo-bar-baz", "FOO__BAR--BAZ"} {
		if got := (Spec{Ecosystem: PyPI, Name: name}).Hash(); got != want {
			t.Errorf("Hash(%q) = %s, want %s", name, got, want)
		}
	}
}
