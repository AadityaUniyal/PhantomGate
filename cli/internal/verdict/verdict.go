// Package verdict turns registry metadata into an explainable risk verdict.
//
// This is engine "metadata-v2" (DESIGN.md §5): a transparent weighted sum of
// signals that can be computed locally from public registry metadata alone.
// Because metadata cannot prove malice, this engine never returns LevelBlock;
// block verdicts require analysis evidence (static or sandbox) from the service.
package verdict

import (
	"fmt"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/registry"
)

// EngineVersion names the scoring rules. v1 added npm scope ownership for missing names;
// v2 adds names the registry refuses (PyPI standard-library names, too-similar names).
const EngineVersion = "metadata-v2"

// Level matches public.verdict_level in the database.
type Level string

const (
	LevelSafe    Level = "safe"
	LevelCaution Level = "caution"
	LevelBlock   Level = "block"
	LevelPhantom Level = "phantom"
	LevelUnknown Level = "unknown"
)

// Severity orders levels for policy comparisons: safe < unknown < caution < block < phantom.
func (l Level) Severity() int {
	switch l {
	case LevelSafe:
		return 0
	case LevelUnknown:
		return 1
	case LevelCaution:
		return 2
	case LevelBlock:
		return 3
	case LevelPhantom:
		return 4
	}
	return 1
}

// ParseLevel validates a level name.
func ParseLevel(s string) (Level, error) {
	switch l := Level(s); l {
	case LevelSafe, LevelCaution, LevelBlock, LevelPhantom, LevelUnknown:
		return l, nil
	}
	return "", fmt.Errorf("unknown level %q (safe, caution, block, phantom, unknown)", s)
}

// Reason is one piece of evidence behind a verdict.
type Reason struct {
	Signal  string  `json:"signal"`
	Message string  `json:"message"`
	Weight  float64 `json:"weight"`
}

// Result is a verdict with its evidence.
type Result struct {
	Level         Level     `json:"level"`
	Score         float64   `json:"score"`
	Reasons       []Reason  `json:"reasons"`
	EngineVersion string    `json:"engine_version"`
	EvaluatedAt   time.Time `json:"evaluated_at"`
}

// Thresholds from DESIGN.md §5.3.
const (
	cautionAt = 30
	blockAt   = 70
	// metadataCap keeps metadata-only scores below the block threshold.
	metadataCap = blockAt - 1
)

// Signal weights. Positive raises risk, negative lowers it.
const (
	wYoungUnder14d   = 35
	wYoungUnder90d   = 15
	wFewReleases     = 10
	wInstallScripts  = 20
	wSparseMetadata  = 10
	wLowDownloads    = 10
	wSingleMaintain  = 5
	wEstablished     = -40
	wScopeOwned      = -40 // missing name in a held npm scope: only the owner can publish it
	wRefused         = -60 // missing name the registry will not let anyone register
	youngStrictDays  = 14
	youngLooseDays   = 90
	establishedYears = 2
)

// FromMetadata scores a package from registry metadata. now is injected for tests.
func FromMetadata(md *registry.Metadata, now time.Time) Result {
	r := Result{EngineVersion: EngineVersion, EvaluatedAt: now.UTC()}
	registryName := map[string]string{"pypi": "PyPI", "npm": "npm"}[string(md.Ecosystem)]

	if !md.Exists {
		r.Level, r.Score = LevelPhantom, 100
		r.add("not_found", fmt.Sprintf("No package with this name exists on %s. It may be an AI hallucination — do not install a lookalike.", registryName), 100)
		if scope := registry.Scope(md.Name); scope != "" && md.ScopeOwned != nil {
			if *md.ScopeOwned {
				r.Score += r.add("scope_owned", fmt.Sprintf("The scope @%s already belongs to an npm user or organisation, so only its owner can publish this name; an outsider cannot squat it. Check that owner's real package names.", scope), wScopeOwned)
			} else {
				r.add("scope_unclaimed", fmt.Sprintf("No npm user or organisation holds @%s: anyone could claim the scope and publish this exact name.", scope), 0)
			}
		}
		switch md.Refused {
		case registry.RefusedStdlib:
			r.Score += r.add("stdlib_name", fmt.Sprintf("PyPI refuses new projects named after Python standard-library modules, so nobody can register %q. The module ships with Python (or did in an older version); there is nothing to install, or the intended package has a different name.", md.Name), wRefused)
		case registry.RefusedSimilar:
			r.Score += r.add("too_similar", fmt.Sprintf("%s refuses new names that differ from an existing package only by . _ - characters, and %q exists, so this name cannot be squatted. %q is probably what was meant: check it before installing.", registryName, md.SimilarTo, md.SimilarTo), wRefused)
		}
		return r
	}

	score := 0.0
	ageDays := -1.0
	if !md.CreatedAt.IsZero() {
		ageDays = now.Sub(md.CreatedAt).Hours() / 24
	}

	switch {
	case ageDays >= 0 && ageDays < youngStrictDays:
		score += r.add("young_package", fmt.Sprintf("First published %s ago.", humanAge(ageDays)), wYoungUnder14d)
	case ageDays >= 0 && ageDays < youngLooseDays:
		score += r.add("young_package", fmt.Sprintf("First published %s ago.", humanAge(ageDays)), wYoungUnder90d)
	}

	if md.ReleaseCount <= 2 {
		score += r.add("few_releases", fmt.Sprintf("Only %d release(s) published.", md.ReleaseCount), wFewReleases)
	}

	if md.InstallScripts != nil && *md.InstallScripts {
		msg := "Runs package code during installation (npm lifecycle script)."
		if md.Ecosystem == "pypi" {
			msg = "Latest release has no wheel, so pip runs its setup.py during installation."
		}
		score += r.add("install_hook", msg, wInstallScripts)
	}

	if md.RepositoryURL == "" && md.Description == "" {
		score += r.add("sparse_metadata", "No description and no source repository link.", wSparseMetadata)
	}

	if md.MaintainerCount != nil && *md.MaintainerCount <= 1 && ageDays >= 0 && ageDays < youngLooseDays {
		score += r.add("single_new_maintainer", "A single maintainer on a recently created package.", wSingleMaintain)
	}

	if md.WeeklyDownloads != nil && *md.WeeklyDownloads < 100 {
		score += r.add("low_downloads", fmt.Sprintf("%d downloads last week.", *md.WeeklyDownloads), wLowDownloads)
	}

	established := ageDays >= establishedYears*365 && md.ReleaseCount >= 10 &&
		(md.WeeklyDownloads == nil || *md.WeeklyDownloads >= 10_000)
	if established {
		score += r.add("established", fmt.Sprintf("Published for %s with %d releases.", humanAge(ageDays), md.ReleaseCount), wEstablished)
	}

	r.Score = clamp(score, 0, metadataCap)
	switch {
	case r.Score >= cautionAt:
		r.Level = LevelCaution
	default:
		r.Level = LevelSafe
	}
	return r
}

// Unknown is returned when no metadata could be obtained.
func Unknown(reason string, now time.Time) Result {
	r := Result{Level: LevelUnknown, EngineVersion: EngineVersion, EvaluatedAt: now.UTC()}
	r.add("unavailable", reason, 0)
	return r
}

func (r *Result) add(signal, msg string, weight float64) float64 {
	r.Reasons = append(r.Reasons, Reason{Signal: signal, Message: msg, Weight: weight})
	return weight
}

func clamp(v, lo, hi float64) float64 { return max(lo, min(hi, v)) }

func humanAge(days float64) string {
	switch {
	case days < 1:
		return "less than a day"
	case days < 2:
		return "1 day"
	case days < 60:
		return fmt.Sprintf("%d days", int(days))
	case days < 730:
		return fmt.Sprintf("%d months", int(days/30))
	default:
		return fmt.Sprintf("%d years", int(days/365))
	}
}
