package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/manifest"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

func runScan(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("scan", flag.ContinueOnError)
	fs.SetOutput(stderr)
	pf := addPolicyFlags(fs, 3*time.Minute)
	verbose := fs.Bool("verbose", false, "also list packages judged safe")
	fs.Usage = func() {
		fmt.Fprint(stderr, `Usage: phantomgate scan [flags] [manifest or directory ...]

Checks every dependency in requirements*.txt, pyproject.toml, package.json and
package-lock.json / npm-shrinkwrap.json. Directories (default: the current one)
are searched for these files, not recursively.

Flags:
`)
		fs.PrintDefaults()
	}
	if err := fs.Parse(args); err != nil {
		return exitUsage
	}
	opts, ok := pf.options("scan", stderr)
	if !ok {
		return exitUsage
	}

	paths, err := resolveManifests(fs.Args())
	if err != nil {
		fmt.Fprintln(stderr, "scan:", err)
		return exitUsage
	}
	res, err := manifest.ParseFiles(paths)
	if err != nil {
		fmt.Fprintln(stderr, "scan:", err)
		return exitUsage
	}
	return scanAll(ctx, res, opts, *verbose, pf.deps(stderr), stdout, stderr)
}

// resolveManifests expands directories into the manifests they contain.
func resolveManifests(args []string) ([]string, error) {
	if len(args) == 0 {
		args = []string{"."}
	}
	var paths []string
	for _, a := range args {
		info, err := os.Stat(a)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			paths = append(paths, a)
			continue
		}
		found, err := manifest.Discover(a)
		if err != nil {
			return nil, err
		}
		if len(found) == 0 {
			return nil, fmt.Errorf("no supported manifests in %s (looked for requirements*.txt, pyproject.toml, package.json, package-lock.json)", a)
		}
		paths = append(paths, found...)
	}
	if len(paths) == 0 {
		return nil, errors.New("nothing to scan")
	}
	return paths, nil
}

type scanItem struct {
	checkResult
	DeclaredIn string `json:"declared_in"`
	Direct     bool   `json:"direct"`
}

type scanSummary struct {
	Packages int `json:"packages"`
	Safe     int `json:"safe"`
	Caution  int `json:"caution"`
	Block    int `json:"block"`
	Phantom  int `json:"phantom"`
	Unknown  int `json:"unknown"`
	Skipped  int `json:"skipped"`
}

func (s *scanSummary) add(l verdict.Level) {
	switch l {
	case verdict.LevelSafe:
		s.Safe++
	case verdict.LevelCaution:
		s.Caution++
	case verdict.LevelBlock:
		s.Block++
	case verdict.LevelPhantom:
		s.Phantom++
	default:
		s.Unknown++
	}
}

func (s scanSummary) count(l verdict.Level) int {
	return map[verdict.Level]int{
		verdict.LevelSafe: s.Safe, verdict.LevelCaution: s.Caution, verdict.LevelBlock: s.Block,
		verdict.LevelPhantom: s.Phantom, verdict.LevelUnknown: s.Unknown,
	}[l]
}

type scanReport struct {
	Files   []string           `json:"files"`
	Summary scanSummary        `json:"summary"`
	Results []scanItem         `json:"results"`
	Skipped []manifest.Skipped `json:"skipped"`
}

func scanAll(ctx context.Context, res manifest.Result, opts checkOptions, verbose bool, d deps, stdout, stderr io.Writer) int {
	ctx, cancel := context.WithTimeout(ctx, opts.timeout)
	defer cancel()

	specs := make([]pkgname.Spec, len(res.Dependencies))
	for i, dep := range res.Dependencies {
		specs[i] = dep.Spec
	}
	results := checkMany(ctx, specs, opts, d, stderr)

	rep := scanReport{
		Files:   res.Files,
		Results: make([]scanItem, len(results)),
		Skipped: res.Skipped,
	}
	if rep.Skipped == nil {
		rep.Skipped = []manifest.Skipped{}
	}
	rep.Summary.Packages, rep.Summary.Skipped = len(results), len(res.Skipped)
	for i, r := range results {
		rep.Results[i] = scanItem{checkResult: r, DeclaredIn: res.Dependencies[i].Source, Direct: res.Dependencies[i].Direct}
		rep.Summary.add(r.Verdict.Level)
	}

	if opts.jsonOut {
		if err := writeJSON(stdout, rep); err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return exitUsage
		}
	} else {
		renderScan(stdout, rep, verbose, useColor(stdout))
	}
	return exitCode(results, opts)
}

// scanOrder lists the most severe findings first; unknown sits after real findings.
var scanOrder = map[verdict.Level]int{
	verdict.LevelPhantom: 0, verdict.LevelBlock: 1, verdict.LevelCaution: 2, verdict.LevelUnknown: 3, verdict.LevelSafe: 4,
}

func renderScan(w io.Writer, rep scanReport, verbose, color bool) {
	paint := painter(color)
	s := rep.Summary

	fmt.Fprintf(w, "%s  %s · %s\n", paint(ansiBold, "PhantomGate scan"),
		plural(len(rep.Files), "manifest"), plural(s.Packages, "package"))
	var parts []string
	for _, l := range []verdict.Level{verdict.LevelSafe, verdict.LevelCaution, verdict.LevelBlock, verdict.LevelPhantom, verdict.LevelUnknown} {
		if n := s.count(l); n > 0 || l == verdict.LevelSafe {
			st := levelStyle[l]
			parts = append(parts, paint(st.ansi, fmt.Sprintf("%s %d %s", st.symbol, n, l)))
		}
	}
	if s.Skipped > 0 {
		parts = append(parts, paint(ansiDim, fmt.Sprintf("· %d skipped", s.Skipped)))
	}
	fmt.Fprintln(w, "  "+strings.Join(parts, "   "))

	items := append([]scanItem(nil), rep.Results...)
	sort.SliceStable(items, func(i, j int) bool {
		return scanOrder[items[i].Verdict.Level] < scanOrder[items[j].Verdict.Level]
	})
	for _, it := range items {
		safe := it.Verdict.Level == verdict.LevelSafe
		if safe && !verbose {
			continue
		}
		fmt.Fprintln(w)
		relation := "transitive"
		if it.Direct {
			relation = "direct"
		}
		renderVerdict(w, it.checkResult, paint, !safe, it.DeclaredIn+" · "+relation)
	}

	if len(rep.Skipped) > 0 {
		fmt.Fprintf(w, "\n%s\n", paint(ansiBold, "Not checked (not from a registry)"))
		for _, sk := range rep.Skipped {
			fmt.Fprintf(w, "  %s  %s %s\n", sk.Value, paint(ansiDim, "— "+sk.Reason+" ·"), paint(ansiDim, sk.Source))
		}
	}

	fmt.Fprintln(w)
	if s.Caution+s.Block+s.Phantom+s.Unknown == 0 {
		st := levelStyle[verdict.LevelSafe]
		fmt.Fprintln(w, paint(st.ansi, st.symbol+" No risky dependencies found."))
	}
	if s.Safe > 0 && !verbose {
		fmt.Fprintln(w, paint(ansiDim, fmt.Sprintf("%s hidden; use --verbose to list them.", plural(s.Safe, "safe package"))))
	}
}

func plural(n int, noun string) string {
	if n == 1 {
		return fmt.Sprintf("%d %s", n, noun)
	}
	return fmt.Sprintf("%d %ss", n, noun)
}
