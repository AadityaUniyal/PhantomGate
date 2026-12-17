package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/AadityaUniyal/PhantomGate/cli/internal/verdict"
)

// Terminal colours follow the design tokens: safe green, caution amber,
// block red, phantom violet, unknown grey. Every verdict also carries a
// symbol and a text label, so meaning never depends on colour alone.
var levelStyle = map[verdict.Level]struct{ symbol, ansi string }{
	verdict.LevelSafe:    {"✓", "\x1b[38;2;63;182;139m"},
	verdict.LevelCaution: {"!", "\x1b[38;2;229;164;59m"},
	verdict.LevelBlock:   {"✕", "\x1b[38;2;240;82;79m"},
	verdict.LevelPhantom: {"◌", "\x1b[38;2;139;133;255m"},
	verdict.LevelUnknown: {"?", "\x1b[38;2;124;131;140m"},
}

const (
	ansiReset = "\x1b[0m"
	ansiBold  = "\x1b[1m"
	ansiDim   = "\x1b[2m"
)

func painter(color bool) func(code, s string) string {
	return func(code, s string) string {
		if !color {
			return s
		}
		return code + s + ansiReset
	}
}

func renderResults(w io.Writer, results []checkResult, color bool) {
	paint := painter(color)
	for i, r := range results {
		if i > 0 {
			fmt.Fprintln(w)
		}
		renderVerdict(w, r, paint, true, "")
	}
}

// renderVerdict prints the verdict line, an optional detail line and, if asked, the reasons.
func renderVerdict(w io.Writer, r checkResult, paint func(code, s string) string, reasons bool, detail string) {
	st := levelStyle[r.Verdict.Level]
	label := strings.ToUpper(string(r.Verdict.Level))
	header := fmt.Sprintf("%s %-8s %s", st.symbol, label, r.Ref)
	fmt.Fprint(w, paint(st.ansi+ansiBold, header))
	if r.Verdict.Level != verdict.LevelUnknown {
		fmt.Fprint(w, paint(ansiDim, fmt.Sprintf("  risk %.0f/100", r.Verdict.Score)))
	}
	switch r.Source {
	case "cache":
		fmt.Fprint(w, paint(ansiDim, "  (cached)"))
	case "service":
		fmt.Fprint(w, paint(ansiDim, "  (PhantomGate analysis)"))
	case "registry":
		fmt.Fprint(w, paint(ansiDim, "  (registry metadata)"))
	}
	fmt.Fprintln(w)
	if detail != "" {
		fmt.Fprintf(w, "  %s\n", paint(ansiDim, detail))
	}
	if !reasons {
		return
	}
	for _, reason := range r.Verdict.Reasons {
		sign := " "
		switch {
		case reason.Weight > 0:
			sign = "+"
		case reason.Weight < 0:
			sign = "−"
		}
		fmt.Fprintf(w, "  %s %s\n", paint(ansiDim, sign), reason.Message)
	}
}

func writeJSON(w io.Writer, v any) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	return enc.Encode(v)
}

// useColor honours NO_COLOR (https://no-color.org) and only colours terminals.
func useColor(w io.Writer) bool {
	if _, ok := os.LookupEnv("NO_COLOR"); ok {
		return false
	}
	f, ok := w.(*os.File)
	if !ok {
		return false
	}
	info, err := f.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}
