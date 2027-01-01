"""Compare PhantomGate's analyzer with GuardDog on the same sets.

    python bench/compare.py test benign-oct

Reads results/<set>.jsonl (ours) and results/guarddog-<set>.jsonl, keeps the releases both tools
scanned without error, and writes results/guarddog-summary.md. The mapping is the one fixed in
guarddog.py: high_risk against block, suspicious or high_risk against caution or block.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from report import pct

HERE = Path(__file__).parent
GD_BLOCK = {"high_risk"}
GD_FLAG = {"suspicious", "high_risk"}


def key(r: dict) -> tuple:
    return (r["blob"],) if r.get("blob") else (r["ecosystem"], r["name"], r["version"])


def load(path: Path) -> dict:
    return {key(r): r for r in map(json.loads, open(path, encoding="utf-8"))}


def pairs(name: str) -> list[tuple[dict, dict]]:
    ours, gd = load(HERE / "results" / f"{name}.jsonl"), load(HERE / "results" / f"guarddog-{name}.jsonl")
    both = [(ours[k], gd[k]) for k in ours.keys() & gd.keys()]
    return sorted(((o, g) for o, g in both if o["level"] != "error" and g["gd_label"] != "error"),
                  key=lambda p: key(p[0]))


def rates(ps: list[tuple[dict, dict]]) -> dict:
    n = len(ps)
    return {"n": n,
            "ours_block": sum(o["level"] == "block" for o, _ in ps),
            "ours_flag": sum(o["level"] in ("caution", "block") for o, _ in ps),
            "gd_block": sum(g["gd_label"] in GD_BLOCK for _, g in ps),
            "gd_flag": sum(g["gd_label"] in GD_FLAG for _, g in ps)}


def overlap(ps: list[tuple[dict, dict]]) -> tuple[int, int, int, int]:
    """Flagged by both, ours only, GuardDog only, neither."""
    o = [p[0]["level"] in ("caution", "block") for p in ps]
    g = [p[1]["gd_label"] in GD_FLAG for p in ps]
    return (sum(a and b for a, b in zip(o, g)), sum(a and not b for a, b in zip(o, g)),
            sum(b and not a for a, b in zip(o, g)), sum(not a and not b for a, b in zip(o, g)))


def section(name: str) -> list[str]:
    ps = pairs(name)
    malicious = ps and ps[0][0]["label"] == "malicious"
    what = "malware caught" if malicious else "legitimate releases flagged (false positives)"
    lines = [f"## {name}: {what}", "",
             f"{len(ps)} releases scanned by both without error. Engines: "
             f"`{ps[0][0]['engine'] if ps else '–'}` and `{ps[0][1]['engine'] if ps else '–'}`.", "",
             "| Ecosystem | n | PhantomGate block | GuardDog high_risk | PhantomGate caution or block | GuardDog suspicious or worse |",
             "|---|---|---|---|---|---|"]
    for eco in ("npm", "pypi", "all"):
        sub = [p for p in ps if eco == "all" or p[0]["ecosystem"] == eco]
        r = rates(sub)
        lines.append(f"| {eco} | {r['n']} | {pct(r['ours_block'], r['n'])} | {pct(r['gd_block'], r['n'])} | "
                     f"{pct(r['ours_flag'], r['n'])} | {pct(r['gd_flag'], r['n'])} |")
    both, ours_only, gd_only, neither = overlap(ps)
    lines += ["", f"Flagged by both {both}, PhantomGate only {ours_only}, GuardDog only {gd_only}, neither {neither}.", ""]
    return lines


def main(names: list[str]) -> int:
    out = ["# PhantomGate and GuardDog on the same releases", "",
           "Percentages carry 95% Wilson intervals. GuardDog ran its source-code rules only, offline "
           "(see guarddog.py).", ""]
    for name in names:
        out += section(name)
    path = HERE / "results" / "guarddog-summary.md"
    path.write_text("\n".join(out), encoding="utf-8", newline="\n")
    print("\n".join(out))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["test", "benign-oct"]))
