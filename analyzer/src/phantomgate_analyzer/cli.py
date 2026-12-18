"""phantomgate-analyze: analyse one release locally, or work through queued static jobs.

  analyze npm:left-pad[@1.3.0]   print findings and the verdict (no database)
  work                           claim 'static' jobs from Supabase and record results

Analysis only reads archives as data: nothing is installed, imported, executed or written
to disk. Output avoids package code beyond one-line evidence snippets.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import sys

from . import ENGINE_VERSION, __version__
from .analyze import Report, analyse, to_payload
from .fetch import FetchError
from .store import StoreError, Supabase


def parse_ref(ref: str) -> tuple[str, str, str | None]:
    eco, sep, rest = ref.partition(":")
    if not sep or eco not in ("pypi", "npm") or not rest:
        raise SystemExit(f"expected pypi:<name>[@version] or npm:<name>[@version], got {ref!r}")
    at = rest.rfind("@")
    if at > 0:  # an npm scope's leading "@" is not a version separator
        return eco, rest[:at], rest[at + 1:] or None
    return eco, rest, None


def print_report(rep: Report) -> None:
    r = rep.release
    print(f"{r.ecosystem}:{r.name} {r.version}  ->  {rep.level.upper()}  score {rep.score:.0f}/100  ({rep.engine})")
    for a in rep.artifacts:
        print(f"  read {a['kind']:<5} {a['filename']}  {a['bytes']:,} bytes  sha256 {a['sha256'][:16]}...")
    if not rep.reasons:
        print("  no findings")
    for x in rep.reasons:
        where = f"{x.get('file', '')}{':' + str(x['line']) if x.get('line') else ''}"
        tag = " [install-time]" if x.get("install_time") else ""
        print(f"  {x['weight']:>3}  {x['signal']}{tag}  {where}")
        print(f"       {x['message']}")
        if x.get("evidence"):
            print(f"       > {x['evidence']}")


def cmd_analyze(args) -> int:
    eco, name, version = parse_ref(args.ref)
    try:
        rep = analyse(eco, name, version, phantom=args.phantom)
    except FetchError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    if args.json:
        json.dump(to_payload(rep, None, None), sys.stdout, indent=2)
        print()
    else:
        print_report(rep)
    return 3 if rep.level == "block" else 0


def cmd_work(args) -> int:
    store = Supabase.from_env()
    if store is None:
        print("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set; nothing to do.", file=sys.stderr)
        return 0 if os.environ.get("GITHUB_ACTIONS") else 2
    worker = f"phantomgate-analyzer/{__version__} {os.environ.get('GITHUB_RUN_ID') or platform.node()}"
    done = failed = 0
    try:
        store.requeue_stale()
        jobs = store.claim(worker, args.limit)
    except StoreError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    for job in jobs:
        p = job.get("payload") or {}
        try:
            rep = analyse(p["ecosystem"], p["name"], p.get("version") or None,
                          phantom=p.get("reason") == "phantom_registered")
            out = store.record(to_payload(rep, job["id"], p.get("package_id")))
            done += 1
            # Jobs come from registered (public) names, so naming them here is safe.
            print(f"job {job['id']}: {p['ecosystem']}:{rep.release.name} {rep.release.version} -> "
                  f"{rep.level} {rep.score:.0f}" + (" (alert raised)" if out and out.get("alert_id") else ""))
        except (FetchError, KeyError, StoreError) as e:
            failed += 1
            msg = f"{type(e).__name__}: {e}"
            print(f"job {job['id']}: failed, will retry with backoff ({msg})")
            try:
                store.fail(job["id"], msg)
            except StoreError as e2:
                print(f"error: could not release job {job['id']}: {e2}", file=sys.stderr)
    print(f"static jobs: claimed {len(jobs)}, recorded {done}, failed {failed}  ({ENGINE_VERSION})")
    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as f:
            f.write(f"### Static analyzer\n\nclaimed {len(jobs)}, recorded {done}, failed {failed}\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="phantomgate-analyze", description=__doc__.splitlines()[0])
    ap.add_argument("--version", action="version", version=__version__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("analyze", help="analyse one release and print the result")
    a.add_argument("ref", help="pypi:<name>[@version] or npm:<name>[@version]")
    a.add_argument("--json", action="store_true", help="print the record_analysis payload")
    a.add_argument("--phantom", action="store_true", help="treat it as a registered phantom name")
    a.set_defaults(func=cmd_analyze)
    w = sub.add_parser("work", help="process queued static-analysis jobs (service role)")
    w.add_argument("--limit", type=int, default=10)
    w.set_defaults(func=cmd_work)
    args = ap.parse_args(argv)
    return args.func(args)
