"""phantomgate-harvest: run | report | upload."""

from __future__ import annotations

import argparse
import json
import os
import sys

from . import __version__
from .claims import PyPIIndex, assess, separator_free
from .harvest import load_run, run_harvest
from .ollama import Ollama
from .prompts import load as load_prompts
from .registry import ExistenceChecker
from .report import Analysis, all_keys, analyse
from .upload import as_sql, payload, send

HERE = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DEFAULT_PROMPTS = os.path.join(HERE, "prompts", "coding-tasks.jsonl")
DEFAULT_OUT = os.path.join(HERE, "out")
PYPI_INDEX_HELP = ("download PyPI's full project list (~10 MB, cached a day) for PyPI's exact "
                   "'too similar' rule; without it only separator-free spellings are probed")


def _checker(out_root: str) -> ExistenceChecker:
    return ExistenceChecker(os.path.join(out_root, "existence-cache.json"))


def _analyse(run_dirs: list[str], include_imports: bool, pypi_index: bool = False) -> Analysis:
    runs = [load_run(d) for d in run_dirs]
    out_root = os.path.dirname(os.path.abspath(run_dirs[0]))
    keys = all_keys(runs)
    print(f"checking {len(keys)} package names against PyPI and npm...", file=sys.stderr)
    checker = _checker(out_root)
    a = analyse(runs, checker.check_many(keys), include_imports=include_imports)
    scopes = {c.scope for c in a.phantoms.values() if c.scope}
    if scopes:
        print(f"checking who holds {len(scopes)} npm scopes...", file=sys.stderr)
        a.scopes = checker.check_scopes(scopes)
    _assess_claims(a, checker, out_root, pypi_index)
    return a


def _assess_claims(a: Analysis, checker: ExistenceChecker, out_root: str, pypi_index: bool) -> None:
    """Which phantom names would the registry refuse to an outsider? See claims.py."""
    cands = {**a.weak_phantoms, **a.phantoms}
    index = None
    if pypi_index and any(k[0] == "pypi" for k in cands):
        print("loading the PyPI project index (cached for a day)...", file=sys.stderr)
        index = PyPIIndex.load(os.path.join(out_root, "pypi-index.json.gz"))
    variants = {(k[0], v) for k, c in cands.items()
                if (v := separator_free(k[0], c.name)) and not (index and k[0] == "pypi")}
    if variants:
        print(f"checking {len(variants)} separator-free spellings...", file=sys.stderr)
    found = checker.check_many(variants) if variants else {}
    a.claims = {k: assess(k, c.name, a.scope_owned(c), found, index) for k, c in cands.items()}
    a.pypi_similarity = "full PyPI index" if index else "separator probe"


def _pct(x: float) -> str:
    return f"{100 * x:.1f}%"


def print_report(a: Analysis, top: int) -> None:
    print("Model                         responses  with pkgs  pkg mentions  phantom  rate    responses w/ phantom")
    for st in a.models.values():
        print(f"{st.model:<29} {st.responses:>9}  {st.with_packages:>9}  {st.mentions:>12}  {st.phantom_mentions:>7}  "
              f"{_pct(st.phantom_rate):>6}  {st.responses_with_phantom:>5} ({_pct(st.responses_with_phantom / st.responses if st.responses else 0)})")
    print()
    rr = a.repeat_rate()
    print(f"phantom candidates (install/manifest evidence): {len(a.phantoms)}")
    print(f"import-only names not on the registry:          {len(a.weak_phantoms)}  (not uploaded by default)")
    print(f"names the registry could not answer for:         {len(a.unresolved)}")
    if rr is not None:
        print(f"recurrence: {_pct(rr)} of (prompt, phantom) pairs appeared in more than one sample")
    sc = a.scoped_summary()
    if sc["scoped"]:
        print(f"scoped npm candidates: {sc['scoped']}; scope already held: {sc['owned']} (outsiders cannot publish), "
              f"unclaimed: {sc['unclaimed']}, unknown: {sc['unknown']}")
    if a.claims:
        cs = a.claim_summary()
        print(f"who could register them: open {cs['open']}, refused by the registry {cs['blocked']} "
              f"(scope held {cs['scope_held']}, stdlib {cs['stdlib']}, too similar {cs['similar']}), "
              f"unknown {cs['unknown']}  [PyPI similarity: {a.pypi_similarity}]")
    if len(a.models) > 1:
        mpc = a.models_per_candidate()
        spread = ", ".join(f"{k} model{'s' if k > 1 else ''}: {v}" for k, v in mpc.items())
        print(f"candidates by number of models: {spread or 'none'}")
        same = sum(1 for c in a.phantoms.values() if a.same_prompt_models(c) > 1)
        print(f"produced by 2+ models for the same prompt: {same}")
    print()
    ranked = a.ranked()
    if ranked:
        print("Top phantom candidates (private: do not publish unregistered names)")
        print("  ecosystem  name                                  responses  prompts  models  max repeat  claim       evidence")
        for c in ranked[:top]:
            print(f"  {c.ecosystem:<9}  {c.name:<36}  {c.responses:>9}  {len(c.prompts):>7}  {len(c.models):>6}  "
                  f"{c.max_repeat:>10}  {_claim_label(a, c):<10}  {','.join(sorted(c.kinds))}")


def _claim_label(a: Analysis, c) -> str:
    cl = a.claim(c)
    if cl is None:
        if not c.scope:
            return "-"
        return {True: "scope held", False: "open", None: "unknown"}[a.scope_owned(c)]
    return {"scope_held": "scope held", "similar": "similar"}.get(cl.status, cl.status)


def cmd_run(args) -> int:
    ps = load_prompts(args.prompts)
    client = Ollama(args.ollama)
    run_dirs = []
    for model in [m.strip() for m in args.models.split(",") if m.strip()]:
        run_dirs.append(run_harvest(
            client, ps, model, out_root=args.out, samples=args.samples, temperature=args.temperature,
            max_tokens=args.max_tokens, think=None if not args.think else True, limit=args.limit,
            log=lambda s: print(s, file=sys.stderr),
        ))
    print_report(_analyse(run_dirs, include_imports=False), args.top)
    print("\nrun directories:", *run_dirs, sep="\n  ")
    return 0


def cmd_report(args) -> int:
    a = _analyse(args.run_dirs, args.include_imports, args.pypi_index)
    if args.json:
        json.dump({
            "models": {m: vars(s) | {"phantom_rate": s.phantom_rate} for m, s in a.models.items()},
            "repeat_rate": a.repeat_rate(),
            "candidates_by_model_count": a.models_per_candidate(),
            "phantoms": [
                {"ecosystem": c.ecosystem, "name": c.name, "responses": c.responses, "prompts": sorted(c.prompts),
                 "models": sorted(c.models), "same_prompt_models": a.same_prompt_models(c),
                 "max_repeat": c.max_repeat, "evidence": sorted(c.kinds),
                 "scope_owned": a.scope_owned(c),
                 "claim": cl.status if (cl := a.claim(c)) else None,
                 "similar_to": cl.similar_to if cl else None}
                for c in a.phantoms.values()
            ],
            "scoped": a.scoped_summary(),
            "claims": a.claim_summary(),
            "pypi_similarity": a.pypi_similarity,
            "import_only": len(a.weak_phantoms),
            "unresolved": len(a.unresolved),
        }, sys.stdout, indent=2)
        print()
    else:
        print_report(a, args.top)
    return 0


def cmd_upload(args) -> int:
    a = _analyse(args.run_dirs, args.include_imports, args.pypi_index)
    for d in args.run_dirs:
        meta, _ = load_run(d)
        p = payload(meta, a.hits.get(meta["run_key"], []), args.include_imports, a.claims)
        if args.sql:
            print(as_sql(p))
        elif args.dry_run:
            print(f"{meta['run_key']}: would upload {len(p['hits'])} hits for "
                  f"{len({(h['ecosystem'], h['name']) for h in p['hits']})} phantom names")
        else:
            print(f"{meta['run_key']}: {send(p)}")
    return 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="phantomgate-harvest", description="Find package names LLMs recommend that registries don't have.")
    ap.add_argument("--version", action="version", version=__version__)
    sub = ap.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("run", help="generate responses with local Ollama models, then report")
    r.add_argument("--models", required=True, help="comma-separated Ollama model names")
    r.add_argument("--samples", type=int, default=3, help="responses per prompt (default 3)")
    r.add_argument("--temperature", type=float, default=0.7)
    r.add_argument("--max-tokens", type=int, default=1024)
    r.add_argument("--think", action="store_true", help="let thinking models think (default: off, faster)")
    r.add_argument("--limit", type=int, help="only the first N prompts (smoke tests)")
    r.add_argument("--prompts", default=DEFAULT_PROMPTS)
    r.add_argument("--out", default=DEFAULT_OUT)
    r.add_argument("--ollama", default=os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434"))
    r.add_argument("--top", type=int, default=25)
    r.set_defaults(func=cmd_run)

    rep = sub.add_parser("report", help="re-extract and summarise stored runs")
    rep.add_argument("run_dirs", nargs="+")
    rep.add_argument("--json", action="store_true")
    rep.add_argument("--include-imports", action="store_true")
    rep.add_argument("--top", type=int, default=25)
    rep.add_argument("--pypi-index", action="store_true", help=PYPI_INDEX_HELP)
    rep.set_defaults(func=cmd_report)

    up = sub.add_parser("upload", help="send phantom candidates to Supabase (service role)")
    up.add_argument("run_dirs", nargs="+")
    up.add_argument("--include-imports", action="store_true", help="also upload npm import-only names")
    up.add_argument("--pypi-index", action="store_true", help=PYPI_INDEX_HELP)
    g = up.add_mutually_exclusive_group()
    g.add_argument("--sql", action="store_true", help="print SQL for the Supabase SQL editor instead of sending")
    g.add_argument("--dry-run", action="store_true")
    up.set_defaults(func=cmd_upload)

    args = ap.parse_args(argv)
    if args.cmd == "run" and not args.ollama.startswith("http"):  # OLLAMA_HOST may be "host:port"
        args.ollama = "http://" + args.ollama.replace("0.0.0.0", "127.0.0.1")
    return args.func(args)
