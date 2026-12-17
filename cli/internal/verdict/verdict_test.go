package verdict

import (
	"strings"
	"testing"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/registry"
)

var now = time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)

func b(v bool) *bool          { return &v }
func i(v int) *int            { return &v }
func n(v int64) *int64        { return &v }
func daysAgo(d int) time.Time { return now.Add(-time.Duration(d) * 24 * time.Hour) }

func TestFromMetadata(t *testing.T) {
	tests := []struct {
		name       string
		md         registry.Metadata
		wantLevel  Level
		wantSignal []string
	}{
		{
			name:       "missing package is a phantom",
			md:         registry.Metadata{Ecosystem: "pypi", Exists: false},
			wantLevel:  LevelPhantom,
			wantSignal: []string{"not_found"},
		},
		{
			name:       "missing name in a held npm scope is still a phantom",
			md:         registry.Metadata{Ecosystem: "npm", Name: "@acme/made-up", Exists: false, ScopeOwned: b(true)},
			wantLevel:  LevelPhantom,
			wantSignal: []string{"not_found", "scope_owned"},
		},
		{
			name:       "missing name in an unclaimed npm scope",
			md:         registry.Metadata{Ecosystem: "npm", Name: "@nobody/made-up", Exists: false, ScopeOwned: b(false)},
			wantLevel:  LevelPhantom,
			wantSignal: []string{"not_found", "scope_unclaimed"},
		},
		{
			name: "established package is safe",
			md: registry.Metadata{Ecosystem: "npm", Exists: true, CreatedAt: daysAgo(3000), ReleaseCount: 120,
				RepositoryURL: "https://github.com/x/y", Description: "d", InstallScripts: b(false),
				MaintainerCount: i(3), WeeklyDownloads: n(5_000_000)},
			wantLevel:  LevelSafe,
			wantSignal: []string{"established"},
		},
		{
			name: "slopsquat profile is caution, never block from metadata alone",
			md: registry.Metadata{Ecosystem: "npm", Exists: true, CreatedAt: daysAgo(2), ReleaseCount: 1,
				InstallScripts: b(true), MaintainerCount: i(1), WeeklyDownloads: n(3)},
			wantLevel:  LevelCaution,
			wantSignal: []string{"young_package", "few_releases", "install_hook", "sparse_metadata", "single_new_maintainer", "low_downloads"},
		},
		{
			name: "young but otherwise healthy package stays safe",
			md: registry.Metadata{Ecosystem: "pypi", Exists: true, CreatedAt: daysAgo(60), ReleaseCount: 6,
				RepositoryURL: "https://github.com/x/y", Description: "d", InstallScripts: b(false)},
			wantLevel:  LevelSafe,
			wantSignal: []string{"young_package"},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := FromMetadata(&tt.md, now)
			if got.Level != tt.wantLevel {
				t.Errorf("Level = %s (score %.0f), want %s; reasons %+v", got.Level, got.Score, tt.wantLevel, got.Reasons)
			}
			if got.Level != LevelPhantom && got.Score >= blockAt {
				t.Errorf("metadata-only score %.0f reached block threshold", got.Score)
			}
			signals := map[string]bool{}
			for _, r := range got.Reasons {
				signals[r.Signal] = true
			}
			for _, s := range tt.wantSignal {
				if !signals[s] {
					t.Errorf("missing signal %q in %+v", s, got.Reasons)
				}
			}
			if got.EngineVersion != EngineVersion {
				t.Errorf("EngineVersion = %q", got.EngineVersion)
			}
		})
	}
}

func TestSeverityOrder(t *testing.T) {
	order := []Level{LevelSafe, LevelUnknown, LevelCaution, LevelBlock, LevelPhantom}
	for k := 1; k < len(order); k++ {
		if order[k-1].Severity() >= order[k].Severity() {
			t.Errorf("%s should be less severe than %s", order[k-1], order[k])
		}
	}
}

func TestScopeOwnershipScore(t *testing.T) {
	owned := FromMetadata(&registry.Metadata{Ecosystem: "npm", Name: "@acme/x", ScopeOwned: b(true)}, now)
	open := FromMetadata(&registry.Metadata{Ecosystem: "npm", Name: "@nobody/x", ScopeOwned: b(false)}, now)
	unknown := FromMetadata(&registry.Metadata{Ecosystem: "npm", Name: "@maybe/x"}, now)
	if owned.Score != 60 || open.Score != 100 || unknown.Score != 100 {
		t.Errorf("scores owned=%.0f unclaimed=%.0f unknown=%.0f, want 60/100/100", owned.Score, open.Score, unknown.Score)
	}
	if len(unknown.Reasons) != 1 {
		t.Errorf("unknown scope status should add no reason: %+v", unknown.Reasons)
	}
	// Ownership is irrelevant to unscoped names even if a caller sets it.
	plain := FromMetadata(&registry.Metadata{Ecosystem: "npm", Name: "x", ScopeOwned: b(true)}, now)
	if plain.Score != 100 {
		t.Errorf("unscoped score = %.0f, want 100", plain.Score)
	}
}

func TestRefusedNameScore(t *testing.T) {
	stdlib := FromMetadata(&registry.Metadata{Ecosystem: "pypi", Name: "json", Refused: registry.RefusedStdlib}, now)
	similar := FromMetadata(&registry.Metadata{Ecosystem: "npm", Name: "ch-alk", Refused: registry.RefusedSimilar, SimilarTo: "chalk"}, now)
	for name, r := range map[string]Result{"stdlib": stdlib, "similar": similar} {
		if r.Level != LevelPhantom || r.Score != 40 || len(r.Reasons) != 2 {
			t.Errorf("%s: level=%s score=%.0f reasons=%d, want phantom/40/2", name, r.Level, r.Score, len(r.Reasons))
		}
	}
	if stdlib.Reasons[1].Signal != "stdlib_name" || similar.Reasons[1].Signal != "too_similar" {
		t.Errorf("signals = %q, %q", stdlib.Reasons[1].Signal, similar.Reasons[1].Signal)
	}
	if !strings.Contains(similar.Reasons[1].Message, `"chalk"`) {
		t.Errorf("similar reason should name the existing package: %s", similar.Reasons[1].Message)
	}
}
