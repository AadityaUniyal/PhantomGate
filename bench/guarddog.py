"""Run Datadog's GuardDog on a benchmark set, for comparison with PhantomGate's analyzer.

    python bench/guarddog.py test <path-to-dataset-clone> [--workers 4] [--limit N]
    python bench/guarddog.py benign-oct                   # live releases, fetched as run.py does

GuardDog runs in its official Docker image, pinned by digest, with no network and the package on
a tmpfs inside the container. Dataset samples are piped in still encrypted and opened by GuardDog
itself (--zip-password); nothing is written to the host disk, installed or run. Writes
bench/results/guarddog-<set>.jsonl: GuardDog's risk label and the names of the threat rules that
fired, no code.

Verdict mapping, fixed before any run: GuardDog's `high_risk` is compared with our `block`, and
`suspicious` or `high_risk` with our `caution or block`. A release with several archives takes
the worst label, as our analyzer merges findings across archives. Local scans run GuardDog's
source-code rules only: its metadata rules (typosquatting, maintainer e-mail domains) need the
registry and are not part of this comparison.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "analyzer" / "src"))

from phantomgate_analyzer.fetch import download, resolve  # noqa: E402

IMAGE = "ghcr.io/datadog/guarddog@sha256:3dbc783f65f508b95222101cb2cd84d1d5f3e3675e42d6f1329bb9b8a99c8998"
VERSION = "guarddog-3.2.0"
LABELS = ["no_risks_detected", "low", "suspicious", "high_risk"]   # GuardDog's order, worst last
TIMEOUT = 600


def worst(labels: list[str]) -> str:
    return max(labels, key=LABELS.index) if labels else "no_risks_detected"


def threat_rules(results: dict) -> list[str]:
    """Rules that fired, without GuardDog's capability-* rules (plain abilities such as reading
    a file, which nearly every package has)."""
    return sorted(k for k, v in results.items() if v and not k.startswith("capability-"))


def scan(ecosystem: str, filename: str, data: bytes, password: str | None = None) -> dict:
    safe = "".join(c if c.isalnum() or c in "._-" else "_" for c in filename)
    extra = f"--zip-password {password} " if password else ""
    cmd = ["docker", "run", "--rm", "-i", "--network", "none", "--tmpfs", "/work", "--memory", "2g",
           "--entrypoint", "sh", IMAGE, "-c",
           f"cat > /work/{safe} && guarddog {ecosystem} scan /work/{safe} {extra}--output-format json 2>/dev/null"]
    p = subprocess.run(cmd, input=data, capture_output=True, timeout=TIMEOUT)
    doc = json.loads(p.stdout)
    return {"label": doc["risk_score"]["label"], "score": doc["risk_score"]["score"],
            "rules": threat_rules(doc.get("results") or {}), "errors": bool(doc.get("errors"))}


def run_one(job: tuple[str, str | None, dict]) -> dict:
    kind, repo, row = job
    out = {k: row.get(k) for k in ("ecosystem", "name", "version", "blob")}
    out.update(label="benign" if kind == "benign" else "malicious", engine=VERSION)
    t0 = time.perf_counter()
    try:
        if kind == "benign":
            rel = resolve(row["ecosystem"], row["name"], row["version"])
            scans = [scan(row["ecosystem"], a.filename, download(a)[0]) for a in rel.artifacts]
            if not scans:
                raise RuntimeError("the release has no downloadable archive")
        else:
            got = subprocess.run(["git", "-C", repo, "cat-file", "blob", row["blob"]], capture_output=True, check=True)
            scans = [scan(row["ecosystem"], "sample.zip", got.stdout, password="infected")]
        out.update(gd_label=worst([s["label"] for s in scans]), gd_score=max(s["score"] for s in scans),
                   rules=sorted({r for s in scans for r in s["rules"]}), scan_errors=any(s["errors"] for s in scans),
                   error=None)
    except Exception as e:  # recorded per sample; one bad sample must not stop the run
        out.update(gd_label="error", gd_score=None, rules=[], scan_errors=False,
                   error=f"{type(e).__name__}: {str(e)[:200]}")
    out["seconds"] = round(time.perf_counter() - t0, 3)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("set", help="test, dev, or a benign set (benign, benign-oct, ...)")
    ap.add_argument("repo", nargs="?", help="dataset clone (not needed for a benign set)")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--limit", type=int)
    args = ap.parse_args()
    kind = "benign" if args.set.startswith("benign") else "malicious"
    if kind == "malicious" and not args.repo:
        ap.error("a malicious set needs the dataset clone")
    rows = [json.loads(ln) for ln in open(HERE / "sets" / f"{args.set}.jsonl", encoding="utf-8")][: args.limit]
    out_path = HERE / "results" / f"guarddog-{args.set}.jsonl"
    done = 0
    with ThreadPoolExecutor(args.workers) as pool, open(out_path, "w", encoding="utf-8", newline="\n") as out:
        for result in pool.map(run_one, [(kind, args.repo, r) for r in rows]):
            out.write(json.dumps(result, sort_keys=True) + "\n")
            done += 1
            if done % 50 == 0:
                print(f"{done}/{len(rows)}", file=sys.stderr, flush=True)
    print(f"wrote {out_path} ({done} samples)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
