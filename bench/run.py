"""Run the static analyzer and the hook-only baseline on one benchmark set.

    python bench/run.py dev <path-to-dataset-clone> [--workers 8] [--limit N]
    python bench/run.py benign                       # live releases, fetched as in production
    python bench/run.py benign-oct                   # any set named benign*, the same way

Samples are read from the dataset's git objects straight into memory (`git cat-file`): they stay
encrypted zips on disk, are decrypted only in memory by the analyzer, and are never extracted,
installed, imported or run. Writes bench/results/<set>.jsonl: one line per sample with
the verdict, the signals that fired and where the registry facts came from, but no code.
"""

from __future__ import annotations

import argparse
import io
import json
import os
import posixpath
import subprocess
import sys
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "analyzer" / "src"))

from phantomgate_analyzer import ENGINE_VERSION  # noqa: E402
from phantomgate_analyzer.analyze import analyse, analyse_archives  # noqa: E402

PASSWORD = b"infected"            # the dataset's published password for every sample
MAX_INFO = 32 << 20               # cap on the registry record read from a sample
HOOK_SIGNALS = {"install_hook", "pth_exec"}


def registry_name(ecosystem: str, name: str) -> str:
    """The dataset writes npm scopes as @scope@name."""
    if ecosystem == "npm" and name.startswith("@") and name.count("@") >= 2:
        scope, _, rest = name[1:].partition("@")
        return f"@{scope}/{rest}"
    return name


def shallowest(paths: list[str]) -> str | None:
    return min(paths, key=lambda p: (p.count("/"), p)) if paths else None


def prepare(row: dict, data: bytes) -> dict:
    """Where the package sits inside the sample, and what the registry said about it.

    Reads file names freely; reads one member, the registry record (package_info-*.json), with
    the password. Package files themselves are read only by the analyzer.
    """
    zf = zipfile.ZipFile(io.BytesIO(data))
    infos = [i for i in zf.infolist() if not i.is_dir()]
    names = [i.filename for i in infos]
    facts: dict = {"root": None, "has_wheel": None, "install_scripts": None, "layout": "unknown",
                   "facts": "archive"}
    if row["ecosystem"] == "npm":
        root = shallowest([n[: -len("package.json")] for n in names if n.endswith("/package/package.json")])
        if root:
            facts.update(root=root, layout="npm")
    else:
        wheels = [n[: n.index(".dist-info/")] for n in names if ".dist-info/" in n and n.endswith("/WHEEL")]
        if wheels:
            facts.update(root=posixpath.dirname(shallowest(wheels)) + "/", has_wheel=True, layout="wheel")
        else:
            marker = shallowest([n for n in names if posixpath.basename(n) in ("PKG-INFO", "setup.py", "pyproject.toml")
                                 and ".egg-info/" not in n])
            if marker:
                facts.update(root=posixpath.dirname(marker) + "/", layout="sdist")
    info = next((i for i in infos if "/package_info-" in "/" + i.filename and i.filename.endswith(".json")), None)
    if info is not None and info.file_size <= MAX_INFO:
        try:
            doc = json.loads(zf.read(info, pwd=PASSWORD))
        except (ValueError, RuntimeError, zipfile.BadZipFile, NotImplementedError):
            doc = None
        if isinstance(doc, dict) and row["ecosystem"] == "npm":
            v = (doc.get("versions") or {}).get(row["version"])
            if isinstance(v, dict):
                facts.update(install_scripts=v.get("scripts") or {}, facts="registry")
        elif isinstance(doc, dict):
            files = (doc.get("releases") or {}).get(row["version"])
            if isinstance(files, list) and files:
                facts.update(has_wheel=any(f.get("packagetype") == "bdist_wheel" for f in files if isinstance(f, dict)),
                             facts="registry")
    return facts


def analyse_one(job: tuple[dict, bytes]) -> dict:
    row, data = job
    out = {k: row[k] for k in ("ecosystem", "name", "version", "category", "discovered", "blob")}
    out["label"] = "malicious"
    t0 = time.perf_counter()
    try:
        facts = prepare(row, data)
        rep = analyse_archives(row["ecosystem"], registry_name(row["ecosystem"], row["name"]), row["version"],
                               [("sample.zip", data)], password=PASSWORD, root=facts["root"],
                               has_wheel=facts["has_wheel"], install_scripts=facts["install_scripts"])
        signals = sorted({(f.signal, "install" if f.install_time else ("strong" if f.strong else "")) for f in rep.findings})
        out.update(level=rep.level, score=rep.score, engine=rep.engine,
                   signals=[f"{s}@{where}" if where else s for s, where in signals],
                   hook_only=any(s in HOOK_SIGNALS for s, _ in signals),
                   layout=facts["layout"], facts=facts["facts"], error=None)
    except Exception as e:  # recorded per sample; one bad sample must not stop the run
        out.update(level="error", score=None, engine=ENGINE_VERSION, signals=[], hook_only=False,
                   layout=None, facts=None, error=f"{type(e).__name__}: {str(e)[:200]}")
    out["seconds"] = round(time.perf_counter() - t0, 3)
    return out


def analyse_live(row: dict) -> dict:
    """Benign releases are still on the registry: use the production path (download + digest check)."""
    out = {k: row.get(k) for k in ("ecosystem", "name", "version", "subset", "created")}
    out["label"] = "benign"
    t0 = time.perf_counter()
    try:
        rep = analyse(row["ecosystem"], row["name"], row["version"])
        signals = sorted({(f.signal, "install" if f.install_time else ("strong" if f.strong else "")) for f in rep.findings})
        out.update(version=rep.release.version, level=rep.level, score=rep.score, engine=rep.engine,
                   signals=[f"{s}@{where}" if where else s for s, where in signals],
                   hook_only=any(s in HOOK_SIGNALS for s, _ in signals), layout="registry", facts="registry", error=None)
    except Exception as e:
        out.update(level="error", score=None, engine=ENGINE_VERSION, signals=[], hook_only=False,
                   layout=None, facts=None, error=f"{type(e).__name__}: {str(e)[:200]}")
    out["seconds"] = round(time.perf_counter() - t0, 3)
    return out


def fetch_and_analyse(job: tuple[str, dict]) -> dict:
    """Read one sample from the dataset's git objects into memory, then analyse it.

    In a partial clone, git fetches the blob on first read; doing it in the worker lets several
    samples download at once.
    """
    repo, row = job
    got = subprocess.run(["git", "-C", repo, "cat-file", "blob", row["blob"]], capture_output=True)
    if got.returncode != 0:
        out = {k: row[k] for k in ("ecosystem", "name", "version", "category", "discovered", "blob")}
        out.update(label="malicious", level="error", score=None, engine=ENGINE_VERSION, signals=[], hook_only=False,
                   layout=None, facts=None, error="sample unavailable: " + got.stderr.decode(errors="replace")[:200],
                   seconds=0.0)
        return out
    return analyse_one((row, got.stdout))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("set", help="dev, test, or a benign set (benign, benign-oct, ...)")
    ap.add_argument("repo", nargs="?", help="dataset clone (not needed for the benign set)")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--limit", type=int)
    args = ap.parse_args()
    rows = [json.loads(ln) for ln in open(HERE / "sets" / f"{args.set}.jsonl", encoding="utf-8")][: args.limit]
    (HERE / "results").mkdir(exist_ok=True)
    out_path = HERE / "results" / f"{args.set}.jsonl"
    done = 0
    with ProcessPoolExecutor(args.workers) as pool, open(out_path, "w", encoding="utf-8", newline="\n") as out:
        jobs = pool.map(analyse_live, rows) if args.set.startswith("benign") else \
            pool.map(fetch_and_analyse, [(args.repo, r) for r in rows])
        for result in jobs:
            out.write(json.dumps(result, sort_keys=True) + "\n")
            done += 1
            if done % 100 == 0:
                print(f"{done}/{len(rows)}", file=sys.stderr)
    print(f"wrote {out_path} ({done} samples)", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
