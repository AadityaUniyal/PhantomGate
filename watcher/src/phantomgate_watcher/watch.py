"""phantomgate-watch: poll the registry for every watched phantom name and report registrations.

Output rule: this runs in public CI logs, so it never prints a name that is still
unregistered. It prints counts, and the names that have just been registered (those
become public the moment the registry lists them).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import sys
from concurrent.futures import ThreadPoolExecutor

from . import __version__
from .registry import Registry
from .store import StoreError, Supabase


def check(names: list[dict], registry: Registry, workers: int = 4) -> dict:
    """Observe every name; returns the record_watch() payload (without run metadata)."""
    checked, registered, errors = [], [], 0
    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        for n, obs in zip(names, pool.map(lambda n: registry.observe(n["ecosystem"], n["name"]), names)):
            if obs is None:
                errors += 1
            elif obs.exists:
                registered.append({"ecosystem": n["ecosystem"], "name": n["name"], **obs.meta})  # registry spelling wins
            else:
                checked.append({"ecosystem": n["ecosystem"], "name": n["name"]})
    return {"checked": checked, "registered": registered, "errors": errors}


def summary_lines(total: int, result: dict) -> list[str]:
    lines = [f"watched {total} names: still unregistered {len(result['checked'])}, "
             f"newly registered {len(result['registered'])}, registry did not answer {result['errors']}"]
    for r in result["registered"]:
        lines.append(f"REGISTERED {r['ecosystem']}:{r['name']}"
                     + (f" version {r['latest_version']}" if r.get("latest_version") else "")
                     + (f", created {r['registry_created_at']}" if r.get("registry_created_at") else ""))
    return lines


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="phantomgate-watch", description=__doc__.splitlines()[0])
    ap.add_argument("--version", action="version", version=__version__)
    ap.add_argument("--dry-run", action="store_true", help="check the registries but write nothing")
    ap.add_argument("--watchlist-file", help="JSON list of {ecosystem, name} to use instead of Supabase "
                                             "(local testing; implies --dry-run)")
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args(argv)

    started = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    store = None
    if args.watchlist_file:
        with open(args.watchlist_file, encoding="utf-8") as f:
            names = [{"ecosystem": n["ecosystem"], "name": n["name"]} for n in json.load(f)]
        args.dry_run = True
    else:
        store = Supabase.from_env()
        if store is None:
            print("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are not set; nothing to watch.", file=sys.stderr)
            return 0 if os.environ.get("GITHUB_ACTIONS") else 2
        try:
            names = store.watchlist()
        except StoreError as e:
            print(f"error: {e}", file=sys.stderr)
            return 1

    result = check(names, Registry(), args.workers)
    for line in summary_lines(len(names), result):
        print(line)
    for r in result["registered"]:
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::warning title=Phantom name registered::{r['ecosystem']}:{r['name']}")

    if not args.dry_run:
        payload = {**result, "started_at": started,
                   "worker": f"phantomgate-watcher/{__version__} {os.environ.get('GITHUB_RUN_ID') or platform.node()}"}
        try:
            out = store.record(payload)
        except StoreError as e:
            print(f"error: {e}", file=sys.stderr)
            return 1
        print(f"recorded: {out.get('checked', 0)} confirmed unregistered, "
              f"{len(out.get('registered') or [])} newly promoted with alerts")

    if path := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(path, "a", encoding="utf-8") as f:
            f.write("### Phantom watcher\n\n" + "\n".join(f"- {l}" for l in summary_lines(len(names), result)) + "\n")
    return 0
