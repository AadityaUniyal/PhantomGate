"""Draw the benign set: random packages first published in a fixed past window.

    python bench/make_benign.py <path-to-dataset-clone>                     # the September set
    python bench/make_benign.py <clone> --start 2026-10-01 --end 2026-10-29 --name benign-oct

The analyzer's real input is new, obscure packages, so that is what the benign set samples:
500 npm and 500 PyPI releases first published in a window (start inclusive, end exclusive). The
window must have closed more than 60 days before the draw, so the protocol's relabel check runs at once. Each
candidate is kept as benign only if, today:

- the same release is still on the registry (npm security placeholders count as removed);
- OSV has no malicious-package record (MAL-...) for the name, which covers OSSF's data;
- the name is not in Datadog's malicious-package manifest.

Candidates that fail the first check but have a malicious record are relabelled malicious;
removed ones without a record are dropped, since the reason is unknown. Every outcome is
counted in sets/benign-meta.json. Also writes the 40 hard cases from the analyzer README.

Sources: PyPI's changelog (XML-RPC `changelog_since_serial`, project `create` events) and npm's
replication feed (`replicate.npmjs.com/_changes`) with each package's full metadata. Only
metadata is downloaded here; no package archive is fetched.

Known bias: the npm feed lists each package at its latest change only, so npm candidates are
packages whose last change fell inside the window. Packages created then and updated after it
are under-sampled.
"""

from __future__ import annotations

import argparse
import datetime as dt
import http.client
import json
import random
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xmlrpc.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SEED = 20261227
WINDOW_START = dt.datetime(2026, 9, 1, tzinfo=dt.timezone.utc)
WINDOW_END = dt.datetime(2026, 9, 29, tzinfo=dt.timezone.utc)   # exclusive: four weeks
TARGET = 500
OVERDRAW = 1.6                 # candidates drawn per kept release, to absorb dropouts
UA = {"User-Agent": "phantomgate-bench/0.1 (+https://github.com/AadityaUniyal/PhantomGate)"}
OUT = Path(__file__).parent / "sets"
HARD = {
    "npm": ["react", "lodash", "express", "chalk", "commander", "axios", "typescript", "webpack", "sharp", "bcrypt",
            "node-gyp", "puppeteer", "husky", "electron", "sqlite3", "dotenv", "ws", "jsonwebtoken", "core-js", "esbuild"],
    "pypi": ["requests", "django", "flask", "boto3", "paramiko", "cryptography", "pyyaml", "pytest", "keyring",
             "virtualenv", "urllib3", "click", "pydantic", "sqlalchemy", "httpx", "rich", "awscli", "coverage",
             "setuptools", "pywin32"],
}


def get_json(url: str, data: bytes | None = None, tries: int = 4):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers={**UA, **({"Content-Type": "application/json"} if data else {})})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, http.client.HTTPException, OSError):
            pass  # dropped connections and timeouts: retry with backoff
        time.sleep(2 ** attempt)
    raise RuntimeError(f"giving up on {url}")


def rpc_call(rpc: xmlrpc.client.ServerProxy, method: str, *args, tries: int = 5):
    """An XML-RPC call with the same retry policy as get_json: PyPI drops long responses now and then."""
    for attempt in range(tries):
        try:
            return getattr(rpc, method)(*args)
        except (http.client.HTTPException, OSError, xmlrpc.client.ProtocolError):
            time.sleep(2 ** attempt)
    raise RuntimeError(f"giving up on PyPI {method}{args}")


def ts(when: dt.datetime) -> int:
    return int(when.timestamp())


# --- PyPI -------------------------------------------------------------------------------

def pypi_candidates(rng: random.Random) -> list[dict]:
    rpc = xmlrpc.client.ServerProxy("https://pypi.org/pypi")
    lo, hi = 0, rpc_call(rpc, "changelog_last_serial")
    start = ts(WINDOW_START)
    while hi - lo > 50_000:            # binary search for a serial just before the window
        mid = (lo + hi) // 2
        page = rpc_call(rpc, "changelog_since_serial", mid)
        if page and page[0][2] < start:
            lo = mid
        else:
            hi = mid
        time.sleep(1)
    created: dict[str, int] = {}
    first_release: dict[str, str] = {}
    serial = lo
    while True:
        page = rpc_call(rpc, "changelog_since_serial", serial)
        if not page:
            break
        for name, version, when, action, ser in page:
            if when < start:
                continue
            if when >= ts(WINDOW_END):
                page = None
                break
            if action == "create":
                created.setdefault(name, when)
            elif action == "new release" and name in created and name not in first_release:
                first_release[name] = version
        if page is None:
            break
        serial = page[-1][4]
        time.sleep(1)
    pool = sorted(n for n in created if n in first_release)
    print(f"pypi: {len(created)} projects created in the window, {len(pool)} with a release", file=sys.stderr)
    picks = rng.sample(pool, min(len(pool), int(TARGET * OVERDRAW)))
    return [{"ecosystem": "pypi", "name": n, "version": first_release[n],
             "created": dt.datetime.fromtimestamp(created[n], dt.timezone.utc).isoformat()} for n in picks]


def pypi_present(c: dict) -> bool:
    doc = get_json(f"https://pypi.org/pypi/{urllib.parse.quote(c['name'])}/{urllib.parse.quote(c['version'])}/json")
    return bool(doc and doc.get("urls"))


# --- npm --------------------------------------------------------------------------------

REPLICATE = "https://replicate.npmjs.com/registry/_changes"


def packument(name: str) -> dict | None:
    try:
        return get_json("https://registry.npmjs.org/" + urllib.parse.quote(name, safe="@"))
    except RuntimeError:
        return None  # one unreachable package is skipped, not fatal


def seq_time(seq: int) -> dt.datetime | None:
    """When the change after `seq` happened: that package's last-modified time."""
    page = get_json(f"{REPLICATE}?since={seq}&limit=5") or {}
    for ch in page.get("results", []):
        if ch.get("deleted"):
            continue
        doc = packument(ch["id"])
        mod = (doc or {}).get("time", {}).get("modified")
        if mod:
            return dt.datetime.fromisoformat(mod.replace("Z", "+00:00"))
    return None


def find_seq(when: dt.datetime, hi: int) -> int:
    lo = 0
    while hi - lo > 2_000:
        mid = (lo + hi) // 2
        t = seq_time(mid)
        if t is not None and t < when:
            lo = mid
        else:
            hi = mid
    return lo


def npm_candidates(rng: random.Random) -> list[dict]:
    top = get_json("https://replicate.npmjs.com/")["update_seq"]
    s0, s1 = find_seq(WINDOW_START, top), find_seq(WINDOW_END, top)
    print(f"npm: window spans feed sequence {s0}..{s1}", file=sys.stderr)
    want = int(TARGET * OVERDRAW)
    found: dict[str, dict] = {}
    tried = 0
    with ThreadPoolExecutor(8) as ex:
        while len(found) < want and tried < 400:
            tried += 1
            page = get_json(f"{REPLICATE}?since={rng.randrange(s0, s1)}&limit=40") or {}
            ids = [ch["id"] for ch in page.get("results", []) if not ch.get("deleted") and ch["id"] not in found]
            for name, doc in zip(ids, ex.map(packument, ids)):
                times = (doc or {}).get("time") or {}
                created = times.get("created")
                if not created:
                    continue
                when = dt.datetime.fromisoformat(created.replace("Z", "+00:00"))
                if not (WINDOW_START <= when < WINDOW_END):
                    continue
                versions = sorted(((t, v) for v, t in times.items() if v not in ("created", "modified")))
                if versions:
                    found[name] = {"ecosystem": "npm", "name": name, "version": versions[0][1], "created": created}
    pool = sorted(found)
    print(f"npm: {len(pool)} packages created in the window from {tried} feed pages", file=sys.stderr)
    return [found[n] for n in rng.sample(pool, min(len(pool), want))]


def npm_present(c: dict) -> bool:
    doc = packument(c["name"])
    v = ((doc or {}).get("versions") or {}).get(c["version"])
    return bool(v) and not str(c["version"]).endswith("-security")


# --- labels -----------------------------------------------------------------------------

def malicious_records(cands: list[dict]) -> set[tuple[str, str]]:
    """Names with an OSV malicious-package record (MAL-...), in batches of 1000."""
    eco = {"npm": "npm", "pypi": "PyPI"}
    hits = set()
    for i in range(0, len(cands), 1000):
        batch = cands[i:i + 1000]
        body = json.dumps({"queries": [{"package": {"name": c["name"], "ecosystem": eco[c["ecosystem"]]}} for c in batch]})
        res = get_json("https://api.osv.dev/v1/querybatch", data=body.encode())
        for c, r in zip(batch, res["results"]):
            if any(v["id"].startswith("MAL-") for v in r.get("vulns") or []):
                hits.add((c["ecosystem"], c["name"]))
    return hits


def datadog_names(repo: str) -> set[tuple[str, str]]:
    out = set()
    for e in ("npm", "pypi"):
        blob = subprocess.run(["git", "-C", repo, "cat-file", "blob", f"HEAD:samples/{e}/manifest.json"],
                              capture_output=True, check=True).stdout
        out |= {(e, n.lower()) for n in json.loads(blob)}
    return out


def main() -> int:
    global WINDOW_START, WINDOW_END
    ap = argparse.ArgumentParser(description="Draw a benign set from a past publication window.")
    ap.add_argument("repo", help="Datadog dataset clone, for its malicious-package manifest")
    ap.add_argument("--start", default=WINDOW_START.date().isoformat(), help="first day, inclusive")
    ap.add_argument("--end", default=WINDOW_END.date().isoformat(), help="last day, exclusive")
    ap.add_argument("--name", default="benign", help="set name: writes sets/<name>.jsonl and its meta")
    args = ap.parse_args()
    utc = dt.timezone.utc
    WINDOW_START = dt.datetime.fromisoformat(args.start).replace(tzinfo=utc)
    WINDOW_END = dt.datetime.fromisoformat(args.end).replace(tzinfo=utc)
    if dt.datetime.now(utc) - WINDOW_END < dt.timedelta(days=60):
        print("The window must have closed more than 60 days ago, so the relabel check means something.")
        return 2
    rng = random.Random(SEED)
    cands = pypi_candidates(rng) + npm_candidates(rng)
    with ThreadPoolExecutor(8) as ex:
        present = list(ex.map(lambda c: npm_present(c) if c["ecosystem"] == "npm" else pypi_present(c), cands))
    mal = malicious_records(cands)
    dd = datadog_names(args.repo)
    outcome = {}
    kept = {"npm": [], "pypi": []}
    relabelled = []
    for c, here in zip(cands, present):
        flagged = (c["ecosystem"], c["name"]) in mal or (c["ecosystem"], c["name"].lower()) in dd
        status = "malicious" if flagged else ("benign" if here else "dropped")
        outcome.setdefault(c["ecosystem"], {}).setdefault(status, 0)
        outcome[c["ecosystem"]][status] += 1
        if status == "malicious":
            relabelled.append({**c, "still_listed": here})
        elif status == "benign" and len(kept[c["ecosystem"]]) < TARGET:
            kept[c["ecosystem"]].append({**c, "subset": "new"})
    # The 40 popular hard cases belong to the first set only; later windows are new packages alone.
    hard = [{"ecosystem": e, "name": n, "version": None, "created": None, "subset": "hard"}
            for e, ns in HARD.items() for n in ns] if args.name == "benign" else []
    rows = sorted(kept["npm"] + kept["pypi"], key=lambda r: (r["ecosystem"], r["name"])) + hard
    with open(OUT / f"{args.name}.jsonl", "w", encoding="utf-8", newline="\n") as f:
        for r in rows:
            f.write(json.dumps(r, sort_keys=True) + "\n")
    with open(OUT / f"{args.name}-relabelled.jsonl", "w", encoding="utf-8", newline="\n") as f:
        for r in relabelled:
            f.write(json.dumps(r, sort_keys=True) + "\n")
    meta = {"seed": SEED, "window": [WINDOW_START.isoformat(), WINDOW_END.isoformat()],
            "checked": dt.datetime.now(dt.timezone.utc).date().isoformat(), "target": TARGET,
            "outcomes": outcome, "kept": {e: len(v) for e, v in kept.items()}, "hard_cases": len(hard)}
    (OUT / f"{args.name}-meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
