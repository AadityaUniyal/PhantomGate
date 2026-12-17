// Command phantomgate checks packages for AI-hallucination and supply-chain risk.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"sync"
	"time"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/cache"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/pkgname"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/registry"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/service"
	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// version is set at build time: -ldflags "-X main.version=v0.1.0".
var version = "dev"

// Exit codes (DESIGN.md §9.2).
const (
	exitAllowed     = 0
	exitBlocked     = 1
	exitUsage       = 2
	exitUnavailable = 3
)

const usage = `PhantomGate — stop hallucinated and weaponised dependencies before install.

Usage:
  phantomgate check [flags] <ecosystem>:<name>[@version] ...
  phantomgate scan  [flags] [manifest or directory ...]
  phantomgate cache stats|clear
  phantomgate version

Examples:
  phantomgate check pypi:requests npm:@types/node
  phantomgate check --fail-on caution --json npm:some-new-package
  phantomgate check --offline pypi:requests     # registry metadata only
  phantomgate scan                              # manifests in the current directory
  phantomgate scan requirements.txt web/package-lock.json

Run 'phantomgate check -h' or 'phantomgate scan -h' for flags.
`

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	os.Exit(run(ctx, os.Args[1:], os.Stdout, os.Stderr))
}

func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprint(stderr, usage)
		return exitUsage
	}
	switch args[0] {
	case "check":
		return runCheck(ctx, args[1:], stdout, stderr)
	case "scan":
		return runScan(ctx, args[1:], stdout, stderr)
	case "cache":
		return runCache(args[1:], stdout, stderr)
	case "version", "--version", "-v":
		fmt.Fprintln(stdout, "phantomgate", version)
		return exitAllowed
	case "help", "-h", "--help":
		fmt.Fprint(stdout, usage)
		return exitAllowed
	}
	fmt.Fprintf(stderr, "unknown command %q\n\n%s", args[0], usage)
	return exitUsage
}

type checkOptions struct {
	failOn     verdict.Level
	failClosed bool
	jsonOut    bool
	noCache    bool
	timeout    time.Duration
}

// policyFlags are shared by check and scan.
type policyFlags struct {
	failOn                                *string
	failClosed, jsonOut, noCache, offline *bool
	timeout                               *time.Duration
}

func addPolicyFlags(fs *flag.FlagSet, defaultTimeout time.Duration) policyFlags {
	return policyFlags{
		failOn:     fs.String("fail-on", "block", "exit 1 when any verdict is at least this severe: caution, block (also fails on phantom) or phantom"),
		failClosed: fs.Bool("fail-closed", false, "treat an unreachable registry as blocking (exit 3) instead of warning"),
		jsonOut:    fs.Bool("json", false, "print results as JSON"),
		noCache:    fs.Bool("no-cache", false, "ignore and do not update the local verdict cache"),
		offline:    fs.Bool("offline", false, "skip the PhantomGate service; use only registry metadata"),
		timeout:    fs.Duration("timeout", defaultTimeout, "overall timeout"),
	}
}

func (f policyFlags) options(cmd string, stderr io.Writer) (checkOptions, bool) {
	level, err := verdict.ParseLevel(*f.failOn)
	if err != nil || level == verdict.LevelSafe || level == verdict.LevelUnknown {
		fmt.Fprintf(stderr, "%s: --fail-on must be caution, block or phantom\n", cmd)
		return checkOptions{}, false
	}
	return checkOptions{failOn: level, failClosed: *f.failClosed, jsonOut: *f.jsonOut, noCache: *f.noCache, timeout: *f.timeout}, true
}

func (f policyFlags) deps(stderr io.Writer) deps {
	d := newDeps(stderr)
	if *f.offline {
		d.service = nil
	}
	return d
}

func runCheck(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("check", flag.ContinueOnError)
	fs.SetOutput(stderr)
	pf := addPolicyFlags(fs, 20*time.Second)
	if err := fs.Parse(args); err != nil {
		return exitUsage
	}
	if fs.NArg() == 0 {
		fmt.Fprintln(stderr, "check: at least one package is required, e.g. pypi:requests")
		return exitUsage
	}
	opts, ok := pf.options("check", stderr)
	if !ok {
		return exitUsage
	}

	specs := make([]pkgname.Spec, 0, fs.NArg())
	for _, ref := range fs.Args() {
		s, err := pkgname.Parse(ref)
		if err != nil {
			fmt.Fprintln(stderr, "check:", err)
			return exitUsage
		}
		specs = append(specs, s)
	}
	return checkAll(ctx, specs, opts, pf.deps(stderr), stdout, stderr)
}

// verdictService is the hosted verdict lookup (service.Client in production).
type verdictService interface {
	Lookup(ctx context.Context, spec pkgname.Spec) (verdict.Result, bool, error)
}

// deps groups external collaborators so tests can replace them.
type deps struct {
	clients func(pkgname.Ecosystem) (registry.Client, error)
	service verdictService // nil skips the service (offline)
	store   *cache.Store   // nil disables caching
	now     func() time.Time
}

func newDeps(stderr io.Writer) deps {
	d := deps{
		clients: func(e pkgname.Ecosystem) (registry.Client, error) { return registry.ForEcosystem(e, nil) },
		service: service.New(),
		now:     time.Now,
	}
	if path, err := cache.DefaultPath(); err == nil {
		d.store = cache.Open(path)
	} else {
		fmt.Fprintln(stderr, "warning: verdict cache disabled:", err)
	}
	return d
}

type checkResult struct {
	Ref      string             `json:"ref"`
	Package  string             `json:"package"`
	Verdict  verdict.Result     `json:"verdict"`
	Metadata *registry.Metadata `json:"metadata,omitempty"`
	// Source is where the verdict came from: "cache", "service" or "registry".
	Source string `json:"source"`
	Cached bool   `json:"cached"`
	// ServiceError is set when the service could not be reached and the CLI fell back.
	ServiceError string `json:"service_error,omitempty"`
}

func checkAll(ctx context.Context, specs []pkgname.Spec, opts checkOptions, d deps, stdout, stderr io.Writer) int {
	ctx, cancel := context.WithTimeout(ctx, opts.timeout)
	defer cancel()

	results := checkMany(ctx, specs, opts, d, stderr)
	if opts.jsonOut {
		if err := writeJSON(stdout, results); err != nil {
			fmt.Fprintln(stderr, "error:", err)
			return exitUsage
		}
	} else {
		renderResults(stdout, results, useColor(stdout))
	}
	return exitCode(results, opts)
}

// checkWorkers bounds concurrent lookups: fast for large manifests, polite to registries.
const checkWorkers = 8

// checkMany checks specs concurrently and returns results in input order.
func checkMany(ctx context.Context, specs []pkgname.Spec, opts checkOptions, d deps, stderr io.Writer) []checkResult {
	results := make([]checkResult, len(specs))
	if len(specs) == 0 {
		return results
	}
	if d.store != nil && !opts.noCache {
		d.store.Batch() // one cache write for the whole run
		defer func() {
			if err := d.store.Flush(); err != nil {
				fmt.Fprintln(stderr, "warning: writing cache:", err)
			}
		}()
	}

	errw := &lockedWriter{w: stderr}
	jobs := make(chan int)
	var wg sync.WaitGroup
	for range min(checkWorkers, len(specs)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := range jobs {
				results[i] = checkOne(ctx, specs[i], opts, d, errw)
			}
		}()
	}
	for i := range specs {
		jobs <- i
	}
	close(jobs)
	wg.Wait()
	return results
}

// exitCode applies the --fail-on / --fail-closed policy (DESIGN.md §9.2).
func exitCode(results []checkResult, opts checkOptions) int {
	code := exitAllowed
	for _, r := range results {
		switch {
		case r.Verdict.Level == verdict.LevelUnknown && opts.failClosed:
			code = max(code, exitUnavailable)
		case r.Verdict.Level != verdict.LevelUnknown && r.Verdict.Level.Severity() >= opts.failOn.Severity():
			code = max(code, exitBlocked)
		}
	}
	return code
}

// lockedWriter serialises warnings written by concurrent checks.
type lockedWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func (l *lockedWriter) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.w.Write(p)
}

// perPackageTimeout stops one slow lookup from using a whole scan's time budget.
const perPackageTimeout = 60 * time.Second

func checkOne(ctx context.Context, s pkgname.Spec, opts checkOptions, d deps, stderr io.Writer) checkResult {
	ctx, cancel := context.WithTimeout(ctx, perPackageTimeout)
	defer cancel()
	res := checkResult{Ref: s.String(), Package: string(s.Ecosystem) + ":" + s.Normalized()}
	key := s.Hash()

	if d.store != nil && !opts.noCache {
		if e, ok, err := d.store.Get(key); err == nil && ok {
			res.Verdict, res.Cached, res.Source = e.Result, true, "cache"
			return res
		} else if err != nil {
			fmt.Fprintln(stderr, "warning: reading cache:", err)
		}
	}

	// 1. The hosted service knows about analysed packages (static/sandbox evidence, phantom matches).
	if d.service != nil {
		v, found, err := d.service.Lookup(ctx, s)
		switch {
		case err != nil:
			res.ServiceError = err.Error() // degrade gracefully to registry metadata
		case found:
			res.Verdict, res.Source = v, "service"
			d.cachePut(key, res, opts, stderr)
			return res
		}
	}

	// 2. Otherwise score public registry metadata locally.
	res.Source = "registry"
	client, err := d.clients(s.Ecosystem)
	if err != nil {
		res.Verdict = verdict.Unknown(err.Error(), d.now())
		return res
	}
	md, err := client.Lookup(ctx, s)
	if err != nil {
		msg := "Could not reach the registry; no verdict."
		switch {
		case errors.Is(err, context.DeadlineExceeded):
			msg = "Timed out reading registry metadata; no verdict. Try a longer --timeout."
		case !errors.Is(err, registry.ErrUnavailable):
			msg = "Lookup failed: " + err.Error()
		}
		res.Verdict = verdict.Unknown(msg, d.now())
		return res
	}

	res.Metadata = md
	res.Verdict = verdict.FromMetadata(md, d.now())
	d.cachePut(key, res, opts, stderr)
	return res
}

func (d deps) cachePut(key string, res checkResult, opts checkOptions, stderr io.Writer) {
	if d.store == nil || opts.noCache {
		return
	}
	if err := d.store.Put(key, res.Package, res.Verdict); err != nil {
		fmt.Fprintln(stderr, "warning: writing cache:", err)
	}
}

func runCache(args []string, stdout, stderr io.Writer) int {
	path, err := cache.DefaultPath()
	if err != nil {
		fmt.Fprintln(stderr, "cache:", err)
		return exitUsage
	}
	store := cache.Open(path)
	if len(args) != 1 {
		fmt.Fprintln(stderr, "usage: phantomgate cache stats|clear")
		return exitUsage
	}
	switch args[0] {
	case "stats":
		total, fresh, err := store.Stats()
		if err != nil {
			fmt.Fprintln(stderr, "cache:", err)
			return exitUsage
		}
		fmt.Fprintf(stdout, "%s\n%d entries, %d fresh\n", store.Path(), total, fresh)
	case "clear":
		if err := store.Clear(); err != nil {
			fmt.Fprintln(stderr, "cache:", err)
			return exitUsage
		}
		fmt.Fprintln(stdout, "cache cleared")
	default:
		fmt.Fprintln(stderr, "usage: phantomgate cache stats|clear")
		return exitUsage
	}
	return exitAllowed
}
