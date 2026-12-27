"""Summarise a benchmark run: recall with 95% Wilson intervals, the baseline, signals, coverage.

    python bench/report.py dev [engine]     # reads results/dev-<engine>.jsonl, writes results/dev-<engine>-summary.md
    python bench/report.py benign [engine]  # false positives, and precision using the same engine's dev recall
"""

from __future__ import annotations

import collections
import json
import math
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).parent
DECISIVE = {"credential_access", "exfil_endpoint", "obfuscated_exec", "env_harvest", "obfuscated_js", "recon_at_install"}


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    r = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return (max(0.0, (c - r) / d), min(1.0, (c + r) / d))


def pct(k: int, n: int) -> str:
    if n == 0:
        return "–"
    lo, hi = wilson(k, n)
    return f"{100 * k / n:.1f}% ({100 * lo:.1f}–{100 * hi:.1f})"


def summarise(name: str) -> str:
    rows = load(name)
    meta = json.loads((HERE / "sets" / "meta.json").read_text(encoding="utf-8"))
    ok = [r for r in rows if r["level"] != "error"]
    groups = collections.defaultdict(list)
    for r in ok:
        groups[(r["ecosystem"], r["category"])].append(r)
        groups[(r["ecosystem"], "all")].append(r)
        groups[("all", "all")].append(r)

    out = [f"# Benchmark results: {name} set", "",
           f"Engine `{ok[0]['engine'] if ok else '?'}` · dataset commit `{meta['commit'][:12]}` · "
           f"seed {meta['seed']} · split {meta['split']} · {len(rows)} samples, "
           f"{len(rows) - len(ok)} errors.", "",
           "Every sample is malicious, so these are recall figures; false-positive rates need the benign "
           "sets. Percentages carry 95% Wilson intervals.", "",
           "## Recall", "",
           "| Ecosystem | Category | n | block | caution or block | hook-only baseline |",
           "|---|---|---|---|---|---|"]
    order = sorted(groups, key=lambda k: (k[0] == "all", k[0], k[1] == "all", k[1]))
    for key in order:
        g = groups[key]
        blk = sum(r["level"] == "block" for r in g)
        cau = sum(r["level"] in ("block", "caution") for r in g)
        hook = sum(r["hook_only"] for r in g)
        out.append(f"| {key[0]} | {key[1].replace('_', ' ')} | {len(g)} | {pct(blk, len(g))} | "
                   f"{pct(cau, len(g))} | {pct(hook, len(g))} |")

    out += ["", "## Signals", "",
            "Samples in which each signal fired anywhere, in install-time code, and as a strong match "
            "outside install-time code (decisive since static-v2).", "",
            "| Signal | npm | PyPI | install-time | strong elsewhere |", "|---|---|---|---|---|"]
    sig = collections.defaultdict(lambda: collections.Counter())
    for r in ok:
        seen = set()
        for s in r["signals"]:
            base, _, where = s.partition("@")
            if (base, "any") not in seen:
                sig[base][r["ecosystem"]] += 1
                seen.add((base, "any"))
            if where and (base, where) not in seen:
                sig[base][where] += 1
                seen.add((base, where))
    n_eco = collections.Counter(r["ecosystem"] for r in ok)
    for base in sorted(sig, key=lambda b: -(sig[b]["npm"] + sig[b]["pypi"])):
        c = sig[base]
        mark = " (decisive)" if base in DECISIVE else ""
        out.append(f"| `{base}`{mark} | {c['npm']} / {n_eco['npm']} | {c['pypi']} / {n_eco['pypi']} | {c['install']} | {c['strong']} |")

    none = [r for r in ok if not r["signals"]]
    out += ["", "## Coverage and cost", "",
            f"- No signal at all: {len(none)} of {len(ok)} samples "
            f"({', '.join(f'{k}: {v}' for k, v in collections.Counter(r['ecosystem'] + '/' + r['category'] for r in none).most_common())}).",
            f"- Package layout found: {', '.join(f'{k} {v}' for k, v in collections.Counter(r['layout'] for r in ok).most_common())}.",
            f"- Registry facts from the sample's own registry record: "
            f"{sum(r['facts'] == 'registry' for r in ok)} of {len(ok)}; the rest fall back to the archive.",
            ]
    secs = sorted(r["seconds"] for r in ok)
    if secs:
        out.append(f"- Analysis time per sample (includes reading it from git): median {statistics.median(secs):.2f} s, "
                   f"95th percentile {secs[int(0.95 * (len(secs) - 1))]:.2f} s.")
    errors = collections.Counter((r["error"] or "").split(":")[0] for r in rows if r["level"] == "error")
    if errors:
        out.append(f"- Errors: {', '.join(f'{k} {v}' for k, v in errors.most_common())}.")
    return "\n".join(out) + "\n"


ENGINE = "static-v3"


def load(name: str, engine: str | None = None) -> list[dict]:
    path = HERE / "results" / f"{name}-{engine or ENGINE}.jsonl"
    return [json.loads(ln) for ln in open(path, encoding="utf-8")]


def summarise_benign(recall_set: str = "dev") -> str:
    rows = load("benign")
    meta = json.loads((HERE / "sets" / "benign-meta.json").read_text(encoding="utf-8"))
    ok = [r for r in rows if r["level"] != "error"]
    out = ["# Benchmark results: benign set", "",
           f"Engine `{ok[0]['engine'] if ok else '?'}` · new packages first published "
           f"{meta['window'][0][:10]} to {meta['window'][1][:10]} (end exclusive), relabel check on {meta['checked']} · "
           f"{len(rows)} releases, {len(rows) - len(ok)} errors.", "",
           "Every release here is believed legitimate, so flagged ones are false positives. "
           "Percentages carry 95% Wilson intervals.", "",
           "## False-positive rate", "",
           "| Ecosystem | Subset | n | block | caution or block | hook-only baseline |",
           "|---|---|---|---|---|---|"]
    groups = collections.defaultdict(list)
    for r in ok:
        groups[(r["ecosystem"], r["subset"])].append(r)
        if r["subset"] == "new":
            groups[("all", "new")].append(r)
    for key in sorted(groups, key=lambda k: (k[0] == "all", k[1] != "new", k[0])):
        g = groups[key]
        out.append(f"| {key[0]} | {key[1]} | {len(g)} | {pct(sum(r['level'] == 'block' for r in g), len(g))} | "
                   f"{pct(sum(r['level'] in ('block', 'caution') for r in g), len(g))} | {pct(sum(r['hook_only'] for r in g), len(g))} |")

    flagged = [r for r in ok if r["level"] in ("block", "caution")]
    out += ["", "## What fired on legitimate code", "",
            "| Signal | releases (caution or block) | of all benign releases |", "|---|---|---|"]
    by_sig = collections.Counter()
    any_sig = collections.Counter()
    for r in ok:
        bases = {s.partition("@")[0] for s in r["signals"]}
        any_sig.update(bases)
        if r in flagged:
            by_sig.update(bases)
    for base, n in any_sig.most_common():
        out.append(f"| `{base}`{' (decisive)' if base in DECISIVE else ''} | {by_sig[base]} | {n} / {len(ok)} |")
    blocked = [r for r in ok if r["level"] == "block"]
    if blocked:
        out += ["", "Blocked releases (each needs a look: a real false positive, or malware nobody has reported):", ""]
        out += [f"- {r['ecosystem']}:{r['name']}@{r['version']} ({r['subset']}): {', '.join(r['signals'])}" for r in blocked]

    try:
        mal = [r for r in load(recall_set) if r["level"] != "error"]
    except FileNotFoundError:
        mal = []
    new = groups[("all", "new")]
    if mal and new:
        out += ["", f"## Precision at realistic malware rates (recall from the {recall_set} set)", "",
                "Share of flagged new releases that are really malicious, if this fraction of new releases is malware.", "",
                f"| Malware rate | {ENGINE} block | {ENGINE} caution or block | hook-only |", "|---|---|---|---|"]
        def prec(m: list[dict], b: list[dict], test, base: float) -> str:
            """Point estimate, then a cautious one: recall at its lower bound, FPR at its upper bound."""
            tp, fp = sum(map(test, m)), sum(map(test, b))
            def p_(tpr, fpr):
                denom = tpr * base + fpr * (1 - base)
                return 100 * tpr * base / denom if denom else float("nan")
            return f"{p_(tp / len(m), fp / len(b)):.1f}% (≥ {p_(wilson(tp, len(m))[0], wilson(fp, len(b))[1]):.1f}%)"
        tests = (lambda r: r["level"] == "block", lambda r: r["level"] in ("block", "caution"), lambda r: r["hook_only"])
        for base in (0.01, 0.001, 0.0001):
            out.append(f"| {100 * base:g}% | {' | '.join(prec(mal, new, t, base) for t in tests)} |")
        out += ["", "**At the malware rate measured in this window.** The relabel check found these shares of the drawn "
                "new releases to be known malware:", "",
                f"| Ecosystem | Measured malware rate | {ENGINE} block | {ENGINE} caution or block | hook-only |",
                "|---|---|---|---|---|"]
        for eco in ("npm", "pypi"):
            o = meta["outcomes"].get(eco, {})
            drawn = sum(o.values())
            if not drawn:
                continue
            base = o.get("malicious", 0) / drawn
            m = [r for r in mal if r["ecosystem"] == eco]
            b_ = [r for r in new if r["ecosystem"] == eco]
            if not m or not b_ or base == 0:
                continue
            cells = [prec(m, b_, t, base) for t in tests]
            out.append(f"| {eco} | {pct(o.get('malicious', 0), drawn)} | {' | '.join(cells)} |")
        out += ["", "In brackets: the same figure with recall at its 95% lower bound and the false-positive rate at its "
                "95% upper bound. With no false positives in the sample the point estimate is 100%, so the bracket is the "
                "number to quote."]

    errors = collections.Counter((r["error"] or "").split(":")[0] for r in rows if r["level"] == "error")
    if errors:
        out += ["", f"Errors: {', '.join(f'{k} {v}' for k, v in errors.most_common())}."]
    return "\n".join(out) + "\n"


def main() -> int:
    global ENGINE
    name = sys.argv[1] if len(sys.argv) > 1 else "dev"
    ENGINE = sys.argv[2] if len(sys.argv) > 2 else ENGINE
    text = summarise_benign() if name == "benign" else summarise(name)
    (HERE / "results" / f"{name}-{ENGINE}-summary.md").write_text(text, encoding="utf-8", newline="\n")
    sys.stdout.reconfigure(encoding="utf-8")  # the Windows console default can't print ≥ or –
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
