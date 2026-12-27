"""Summarise a benchmark run: recall with 95% Wilson intervals, the baseline, signals, coverage.

    python bench/report.py dev        # reads results/dev-static.jsonl, writes results/dev-summary.md
"""

from __future__ import annotations

import collections
import json
import math
import statistics
import sys
from pathlib import Path

HERE = Path(__file__).parent
DECISIVE = {"credential_access", "exfil_endpoint", "obfuscated_exec", "env_harvest", "obfuscated_js"}


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    p = k / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    r = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return ((c - r) / d, (c + r) / d)


def pct(k: int, n: int) -> str:
    if n == 0:
        return "–"
    lo, hi = wilson(k, n)
    return f"{100 * k / n:.1f}% ({100 * lo:.0f}–{100 * hi:.0f})"


def summarise(name: str) -> str:
    rows = [json.loads(ln) for ln in open(HERE / "results" / f"{name}-static.jsonl", encoding="utf-8")]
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
            "Share of samples in which each signal fired, anywhere and in install-time code.", "",
            "| Signal | npm | PyPI | of which install-time |", "|---|---|---|---|"]
    sig = collections.defaultdict(lambda: collections.Counter())
    for r in ok:
        seen = set()
        for s in r["signals"]:
            base, _, where = s.partition("@")
            if (base, "any") not in seen:
                sig[base][r["ecosystem"]] += 1
                seen.add((base, "any"))
            if where and (base, "it") not in seen:
                sig[base]["install"] += 1
                seen.add((base, "it"))
    n_eco = collections.Counter(r["ecosystem"] for r in ok)
    for base in sorted(sig, key=lambda b: -(sig[b]["npm"] + sig[b]["pypi"])):
        c = sig[base]
        mark = " (decisive)" if base in DECISIVE else ""
        out.append(f"| `{base}`{mark} | {c['npm']} / {n_eco['npm']} | {c['pypi']} / {n_eco['pypi']} | {c['install']} |")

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


def main() -> int:
    name = sys.argv[1] if len(sys.argv) > 1 else "dev"
    text = summarise(name)
    (HERE / "results" / f"{name}-summary.md").write_text(text, encoding="utf-8", newline="\n")
    print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
