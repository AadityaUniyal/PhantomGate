"""Draw the dev and test sets of malicious samples from a local copy of Datadog's dataset.

    python bench/make_sets.py <path-to-dataset-clone>

The clone may be partial (`git clone --filter=blob:none --no-checkout`): this script reads only
the file list, so no sample is downloaded. Writes bench/sets/dev.jsonl and bench/sets/test.jsonl,
one sample per line (ecosystem, name, version, category, discovery date, git blob id), and
bench/sets/meta.json with the dataset commit and seed. See bench/README.md for the rules.
"""

from __future__ import annotations

import json
import random
import re
import subprocess
import sys
from pathlib import Path

SEED = 20261227
SPLIT = "2025-07-01"          # discovery date: before -> dev, on or after -> test
CAPS = {"malicious_intent": 500, "compromised_lib": 250}   # per ecosystem, per set
ECOSYSTEMS = ("npm", "pypi")
OUT = Path(__file__).parent / "sets"


def git(repo: str, *args: str) -> str:
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, check=True).stdout


def samples(repo: str) -> list[dict]:
    """Every npm and PyPI sample, from the tree listing alone (no --long: sizes would fetch blobs)."""
    out = []
    listing = git(repo, "ls-tree", "-r", "HEAD", *(f"samples/{e}" for e in ECOSYSTEMS))
    for line in listing.splitlines():
        meta, path = line.split("\t", 1)
        m = re.fullmatch(r"samples/(\w+)/(\w+)/(.+)/([^/]+)/(\d{4}-\d{2}-\d{2})-[^/]*\.zip", path)
        if not m:
            continue
        eco, cat, name, version, date = m.groups()
        out.append({"ecosystem": eco, "category": cat, "name": name, "version": version,
                    "discovered": date, "blob": meta.split()[2]})
    return out


def oldest_per_name(rows: list[dict]) -> list[dict]:
    """One sample per package name, so one campaign's many versions cannot dominate."""
    best: dict[str, dict] = {}
    for r in sorted(rows, key=lambda r: (r["discovered"], r["version"], r["blob"])):
        best.setdefault(r["name"], r)
    return sorted(best.values(), key=lambda r: r["name"])


def draw(rows: list[dict], rng: random.Random) -> list[dict]:
    chosen = []
    for eco in ECOSYSTEMS:
        for cat, cap in CAPS.items():
            pool = oldest_per_name([r for r in rows if r["ecosystem"] == eco and r["category"] == cat])
            chosen += rng.sample(pool, min(cap, len(pool)))
    return sorted(chosen, key=lambda r: (r["ecosystem"], r["category"], r["name"]))


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    repo = sys.argv[1]
    rows = samples(repo)
    # A name seen before the split belongs to dev only, so the test set has no near-duplicates
    # of packages the rules were tuned on.
    dev_names = {(r["ecosystem"], r["name"]) for r in rows if r["discovered"] < SPLIT}
    dev_rows = [r for r in rows if r["discovered"] < SPLIT]
    test_rows = [r for r in rows if r["discovered"] >= SPLIT and (r["ecosystem"], r["name"]) not in dev_names]
    rng = random.Random(SEED)
    sets = {"dev": draw(dev_rows, rng), "test": draw(test_rows, rng)}
    OUT.mkdir(exist_ok=True)
    for name, chosen in sets.items():
        with open(OUT / f"{name}.jsonl", "w", encoding="utf-8", newline="\n") as f:
            for r in chosen:
                f.write(json.dumps(r, sort_keys=True) + "\n")
    counts = {name: {f"{e}/{c}": sum(1 for r in s if r["ecosystem"] == e and r["category"] == c)
                     for e in ECOSYSTEMS for c in CAPS} for name, s in sets.items()}
    meta = {"dataset": "https://github.com/DataDog/malicious-software-packages-dataset",
            "commit": git(repo, "rev-parse", "HEAD").strip(), "seed": SEED, "split": SPLIT,
            "caps": CAPS, "counts": counts}
    (OUT / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(counts, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
