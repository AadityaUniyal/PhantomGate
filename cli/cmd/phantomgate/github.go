package main

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// GitHub Actions output (--format github): plain text for the log, one annotation per
// risky package on its manifest line, a Markdown job summary and step outputs.
// https://docs.github.com/actions/reference/workflow-commands-for-github-actions

func renderGitHub(w io.Writer, rep scanReport, opts checkOptions, verbose bool) error {
	items := append([]scanItem(nil), rep.Results...)
	sort.SliceStable(items, func(i, j int) bool {
		return scanOrder[items[i].Verdict.Level] < scanOrder[items[j].Verdict.Level]
	})
	for _, it := range items {
		if it.Verdict.Level == verdict.LevelSafe {
			continue
		}
		fmt.Fprintln(w, annotation(it, opts))
	}

	// The text report repeats names and values from the manifests. A hostile value must not
	// be able to start a line with "::" and so be read as a workflow command.
	var text bytes.Buffer
	renderScan(&text, rep, verbose, false)
	sc := bufio.NewScanner(&text)
	sc.Buffer(make([]byte, 64*1024), 1<<20)
	for sc.Scan() {
		fmt.Fprintln(w, neutralise(sc.Text()))
	}

	if path := os.Getenv("GITHUB_STEP_SUMMARY"); path != "" {
		if err := appendFile(path, summaryMarkdown(rep, opts)); err != nil {
			return fmt.Errorf("writing job summary: %w", err)
		}
	}
	if path := os.Getenv("GITHUB_OUTPUT"); path != "" {
		if err := appendFile(path, stepOutputs(rep)); err != nil {
			return fmt.Errorf("writing step outputs: %w", err)
		}
	}
	return nil
}

// annotation is an error when the verdict fails the --fail-on policy, otherwise a warning.
func annotation(it scanItem, opts checkOptions) string {
	cmd := "warning"
	if fails(it.Verdict.Level, opts) {
		cmd = "error"
	}
	file, line := splitSource(it.DeclaredIn)
	props := []string{}
	if file != "" {
		props = append(props, "file="+escapeProperty(file))
		if line > 0 {
			props = append(props, "line="+strconv.Itoa(line))
		}
	}
	props = append(props, "title="+escapeProperty("PhantomGate: "+headline(it)))
	return fmt.Sprintf("::%s %s::%s", cmd, strings.Join(props, ","), escapeData(message(it)))
}

func fails(l verdict.Level, opts checkOptions) bool {
	if l == verdict.LevelUnknown {
		return opts.failClosed
	}
	return l.Severity() >= opts.failOn.Severity()
}

func headline(it scanItem) string {
	if it.Verdict.Level == verdict.LevelUnknown {
		return it.Ref + " could not be checked"
	}
	return fmt.Sprintf("%s is %s (risk %.0f/100)", it.Ref, it.Verdict.Level, it.Verdict.Score)
}

func message(it scanItem) string {
	var lines []string
	for _, r := range it.Verdict.Reasons {
		lines = append(lines, "• "+r.Message)
	}
	if len(lines) == 0 {
		return headline(it)
	}
	return strings.Join(lines, "\n")
}

// splitSource turns "dir/requirements.txt:12" into a workspace-relative path and a line.
func splitSource(src string) (string, int) {
	file, line := src, 0
	if i := strings.LastIndexByte(src, ':'); i > 0 {
		if n, err := strconv.Atoi(src[i+1:]); err == nil && n > 0 {
			file, line = src[:i], n
		}
	}
	if file == "" {
		return "", 0
	}
	if ws := os.Getenv("GITHUB_WORKSPACE"); ws != "" {
		abs, err := filepath.Abs(file)
		if err == nil {
			if rel, err := filepath.Rel(ws, abs); err == nil && !strings.HasPrefix(rel, "..") {
				file = rel
			}
		}
	}
	return filepath.ToSlash(filepath.Clean(file)), line
}

func escapeData(s string) string {
	return strings.NewReplacer("%", "%25", "\r", "%0D", "\n", "%0A").Replace(s)
}

func escapeProperty(s string) string {
	return strings.NewReplacer("%", "%25", "\r", "%0D", "\n", "%0A", ":", "%3A", ",", "%2C").Replace(s)
}

func neutralise(line string) string {
	line = strings.ReplaceAll(line, "\r", "")
	if strings.HasPrefix(strings.TrimLeft(line, " \t"), "::") {
		return "  " + strings.Replace(line, "::", ": :", 1)
	}
	return line
}

func summaryMarkdown(rep scanReport, opts checkOptions) string {
	s := rep.Summary
	var b strings.Builder
	b.WriteString("## PhantomGate dependency check\n\n")
	scope := fmt.Sprintf("%s in %s", plural(s.Packages, "package"), plural(len(rep.Files), "manifest"))
	if rep.Baseline != "" {
		scope = fmt.Sprintf("%s added by this change (%d unchanged, not checked)",
			plural(s.Packages, "package"), s.Unchanged)
	}
	fmt.Fprintf(&b, "Checked %s against PyPI and npm. Fails on: **%s** or worse.\n\n", scope, opts.failOn)
	fmt.Fprintf(&b, "| Safe | Caution | Block | Phantom | Unknown |\n|---:|---:|---:|---:|---:|\n| %d | %d | %d | %d | %d |\n\n",
		s.Safe, s.Caution, s.Block, s.Phantom, s.Unknown)

	items := append([]scanItem(nil), rep.Results...)
	sort.SliceStable(items, func(i, j int) bool {
		return scanOrder[items[i].Verdict.Level] < scanOrder[items[j].Verdict.Level]
	})
	var rows []string
	for _, it := range items {
		if it.Verdict.Level == verdict.LevelSafe {
			continue
		}
		var reasons []string
		for _, r := range it.Verdict.Reasons {
			reasons = append(reasons, r.Message)
		}
		score := "–"
		if it.Verdict.Level != verdict.LevelUnknown {
			score = fmt.Sprintf("%.0f", it.Verdict.Score)
		}
		status := "warn"
		if fails(it.Verdict.Level, opts) {
			status = "**fail**"
		}
		rows = append(rows, fmt.Sprintf("| `%s` | %s | %s | %s | %s | %s |",
			cell(it.Ref), it.Verdict.Level, score, status, cell(it.DeclaredIn), cell(strings.Join(reasons, "; "))))
	}
	if len(rows) == 0 {
		b.WriteString("No risky dependencies found.\n")
	} else {
		b.WriteString("| Package | Verdict | Risk | Result | Declared in | Why |\n|---|---|---:|---|---|---|\n")
		b.WriteString(strings.Join(rows, "\n") + "\n")
	}
	if len(rep.Skipped) > 0 {
		fmt.Fprintf(&b, "\n%s not checked because they do not come from a registry (local paths, Git or URL references).\n",
			plural(len(rep.Skipped), "reference"))
	}
	b.WriteString("\n")
	return b.String()
}

// cell keeps manifest-derived text from breaking out of a Markdown table cell or adding HTML.
func cell(s string) string {
	return strings.NewReplacer("|", "\\|", "\n", " ", "\r", " ", "<", "&lt;", ">", "&gt;", "`", "'").Replace(s)
}

func stepOutputs(rep scanReport) string {
	s := rep.Summary
	return fmt.Sprintf("checked=%d\nunchanged=%d\nsafe=%d\ncaution=%d\nblock=%d\nphantom=%d\nunknown=%d\n",
		s.Packages, s.Unchanged, s.Safe, s.Caution, s.Block, s.Phantom, s.Unknown)
}

func appendFile(path, content string) error {
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.WriteString(content); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}
