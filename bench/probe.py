"""Probe for signals that are not rules yet: code that runs on import, and publishing from code.

Prints aggregate counts only, never code. Used to decide what static-v3 should and should not
add (results/v3-notes.md). Dev and benign only: the test set must not shape the rules.

    python -I bench/probe.py dev <dataset-clone>      # malicious dev samples, read from git objects in memory
    python -I bench/probe.py benign [n-per-ecosystem] # a random subsample of the benign set, fetched live
"""
from __future__ import annotations

import ast
import collections
import json
import posixpath
import random
import re
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "analyzer" / "src"))
sys.path.insert(0, str(ROOT / "bench"))
from phantomgate_analyzer import archive, fetch  # noqa: E402
from phantomgate_analyzer.rules import NETWORK, SHELL, OBFUSCATED_EXEC, EXFIL_HOSTS, is_test_file  # noqa: E402
import run as bench_run  # noqa: E402

PATTERNS = {"network": NETWORK, "shell": SHELL, "exec": OBFUSCATED_EXEC, "exfil": EXFIL_HOSTS}
JS_REQ = re.compile(r"""(?:require\s*\(\s*|import\s+(?:[\w*{}\s,]+\s+from\s+)?|import\s*\(\s*)['"](\.{1,2}/[^'"]+)['"]""")


# ---- Python: module-level code and what it calls, following relative imports -----------------

def py_module_text(src: str) -> tuple[str, bool]:
    """Source that runs when the module is imported: module-level statements (not function
    bodies, not `if __name__ == "__main__"`), class bodies, and bodies of local functions called
    from those. Returns (text, parsed)."""
    try:
        tree = ast.parse(src)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return src, False
    lines = src.splitlines()
    funcs = {n.name: n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
    chunks, called = [], set()

    def is_main_guard(n: ast.AST) -> bool:
        return isinstance(n, ast.If) and "__name__" in ast.unparse(n.test) and "__main__" in ast.unparse(n.test)

    def take(nodes):
        for n in nodes:
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                # decorators run at import
                for d in n.decorator_list:
                    chunks.append(ast.get_source_segment(src, d) or "")
                continue
            if is_main_guard(n):
                continue
            if isinstance(n, ast.ClassDef):
                take(n.body)
                continue
            seg = "\n".join(lines[n.lineno - 1: (n.end_lineno or n.lineno)])
            chunks.append(seg)
            for c in ast.walk(n):
                if isinstance(c, ast.Call) and isinstance(c.func, ast.Name) and c.func.id in funcs:
                    called.add(c.func.id)

    take(tree.body)
    seen = set()
    while called - seen:
        name = (called - seen).pop()
        seen.add(name)
        f = funcs[name]
        chunks.append("\n".join(lines[f.lineno - 1: (f.end_lineno or f.lineno)]))
        for c in ast.walk(f):
            if isinstance(c, ast.Call) and isinstance(c.func, ast.Name) and c.func.id in funcs:
                called.add(c.func.id)
    return "\n".join(chunks), True


def py_import_scope(texts: dict[str, str]) -> list[str]:
    """Top-level packages' __init__.py and top-level modules, plus package modules they import."""
    skip = {"setup.py", "conftest.py", "noxfile.py", "fabfile.py"}
    py = {p for p in texts if p.endswith(".py") and not is_test_file(p)}
    base = ""
    if not any(p.count("/") <= 1 and (p.endswith("/__init__.py") or "/" not in p) and p not in skip for p in py):
        base = "src/" if any(p.startswith("src/") for p in py) else ""
    start = set()
    for p in py:
        rel = p[len(base):] if p.startswith(base) else None
        if rel is None:
            continue
        if ("/" not in rel and rel not in skip) or (rel.count("/") == 1 and rel.endswith("/__init__.py")):
            start.add(p)
    out, todo = set(), list(start)
    while todo and len(out) < 40:
        p = todo.pop()
        if p in out:
            continue
        out.add(p)
        d = posixpath.dirname(p)
        for m in re.finditer(r"^\s*from\s+(\.+)([\w.]*)\s+import\s+([\w, ]+)", texts[p], re.M):
            up = d
            for _ in range(len(m.group(1)) - 1):
                up = posixpath.dirname(up)
            mod = m.group(2).replace(".", "/")
            cands = []
            if mod:
                cands += [posixpath.join(up, mod + ".py"), posixpath.join(up, mod, "__init__.py")]
            else:
                cands += [posixpath.join(up, n.strip() + ".py") for n in m.group(3).split(",")]
            todo += [c for c in cands if c in texts]
    return sorted(out)


# ---- npm: entry points and the relative files they require -------------------------------------

def npm_entries(pkg: dict) -> list[str]:
    out = []
    main = pkg.get("main")
    out.append(main if isinstance(main, str) and main else "index.js")

    def walk(v):
        if isinstance(v, str):
            out.append(v)
        elif isinstance(v, dict):
            for k, x in v.items():
                if k in (".", "require", "import", "default", "node") or k.startswith("./") is False:
                    walk(x)
    exp = pkg.get("exports")
    if isinstance(exp, (str, dict)):
        walk(exp if isinstance(exp, str) else exp.get(".", exp))
    return out


def resolve_js(p: str, texts: dict[str, str]) -> str | None:
    p = posixpath.normpath(p.lstrip("./") if p.startswith("./") else p)
    for c in (p, p + ".js", p + ".cjs", p + ".mjs", posixpath.join(p, "index.js")):
        if c in texts:
            return c
    return None


def npm_import_scope(texts: dict[str, str]) -> list[str]:
    try:
        pkg = json.loads(texts.get("package.json", "{}"))
    except ValueError:
        pkg = {}
    if not isinstance(pkg, dict):
        pkg = {}
    todo = [r for e in npm_entries(pkg) if (r := resolve_js(e, texts))]
    out = set()
    while todo and len(out) < 40:
        p = todo.pop()
        if p in out:
            continue
        out.add(p)
        for m in JS_REQ.finditer(texts[p]):
            r = resolve_js(posixpath.join(posixpath.dirname(p), m.group(1)), texts)
            if r:
                todo.append(r)
    return sorted(out)


# ---- per release -------------------------------------------------------------------------------

def probe_listing(ecosystem: str, listing, install_files: set[str]) -> dict:
    texts = {m.path: t for m, t in archive.iter_text(listing)}
    if ecosystem == "npm":
        scope = npm_import_scope(texts)
        body = {p: texts[p] for p in scope}
        parsed = None
    else:
        scope = py_import_scope(texts)
        body, ok = {}, []
        for p in scope:
            body[p], good = py_module_text(texts[p])
            ok.append(good)
        parsed = all(ok) if ok else None
    scope = [p for p in scope if p not in install_files]
    hits = {k: any(rx.search(body[p]) for p in scope) for k, rx in PATTERNS.items()}
    file_hits = {k: any(rx.search(texts[p]) for p in scope) for k, rx in PATTERNS.items()}
    pub = any(re.search(r"npm\s+publish", t) for p, t in texts.items() if p.endswith((".js", ".cjs", ".mjs", ".ts", ".py", ".sh")))
    return {"scope_files": len(scope), "parsed": parsed, "hits": hits, "file_hits": file_hits, "publish": pub}


def dev_one(job):
    repo, row, prior = job
    got = subprocess.run(["git", "-C", repo, "cat-file", "blob", row["blob"]], capture_output=True)
    if got.returncode != 0:
        return None
    try:
        facts = bench_run.prepare(row, got.stdout)
        listing = archive.read(got.stdout, "sample.zip", password=bench_run.PASSWORD, root=facts["root"])
        from phantomgate_analyzer.rules import context_for
        has_wheel = facts["has_wheel"] if facts["has_wheel"] is not None else True
        ctx = context_for(row["ecosystem"], listing, has_wheel=has_wheel)
        r = probe_listing(row["ecosystem"], listing, ctx.install_files)
    except Exception as e:  # noqa: BLE001
        return {"error": type(e).__name__}
    r.update(ecosystem=row["ecosystem"], layout=facts["layout"], prior_level=prior["level"],
             no_signal=not prior["signals"])
    return r


def benign_one(row):
    try:
        rel = fetch.resolve(row["ecosystem"], row["name"], row["version"])
        arts = sorted(rel.artifacts, key=lambda a: a.kind != "wheel")
        if not arts:
            return {"error": "no artifact"}
        data, _ = fetch.download(arts[0])
        listing = archive.read(data, arts[0].filename)
        r = probe_listing(row["ecosystem"], listing, set())
    except Exception as e:  # noqa: BLE001
        return {"error": type(e).__name__}
    r.update(ecosystem=row["ecosystem"], layout=arts[0].kind, prior_level=None, no_signal=None)
    return r


def report(rows, label):
    ok = [r for r in rows if r and "error" not in r]
    print(f"\n== {label}: {len(ok)} analysed, {len(rows) - len(ok)} errors")
    for eco in ("npm", "pypi"):
        g = [r for r in ok if r["ecosystem"] == eco]
        if not g:
            continue
        sub = [("all", g)]
        if g[0]["no_signal"] is not None:
            sub.append(("no v2 signal", [r for r in g if r["no_signal"]]))
            sub.append(("v2 safe", [r for r in g if r["prior_level"] == "safe"]))
        for name, s in sub:
            if not s:
                continue
            n = len(s)
            scoped = sum(r["scope_files"] > 0 for r in s)
            line = [f"{eco:4} {name:13} n={n:4} scope found {scoped:4}"]
            for k in PATTERNS:
                line.append(f"{k} {sum(r['hits'][k] for r in s):3}/{sum(r['file_hits'][k] for r in s):3}")
            anyh = sum(r["hits"]["network"] or r["hits"]["shell"] for r in s)
            line.append(f"net|shell {anyh} ({100 * anyh / n:.1f}%)")
            line.append(f"npm-publish-in-code {sum(r.get('publish', False) for r in s)}")
            print("  ".join(line))
    print("(pattern a/b: a = in code that runs on import, b = anywhere in an import-reachable file)")


def main():
    mode = sys.argv[1]
    if mode == "dev":
        repo = sys.argv[2]
        rows = [json.loads(l) for l in open(ROOT / "bench/sets/dev.jsonl", encoding="utf-8")]
        prior = {r["blob"]: r for r in map(json.loads, open(ROOT / "bench/results/dev-static-v2.jsonl", encoding="utf-8"))}  # v2 misses
        with ProcessPoolExecutor(8) as pool:
            res = list(pool.map(dev_one, [(repo, r, prior[r["blob"]]) for r in rows], chunksize=4))
        report(res, "dev (malicious)")
    else:
        n = int(sys.argv[2]) if len(sys.argv) > 2 else 200
        rows = [json.loads(l) for l in open(ROOT / "bench/sets/benign.jsonl", encoding="utf-8")]
        rng = random.Random(20261227)
        pick = []
        for eco in ("npm", "pypi"):
            g = [r for r in rows if r["ecosystem"] == eco and r.get("subset") == "new"]
            pick += rng.sample(g, min(n, len(g)))
        with ProcessPoolExecutor(8) as pool:
            res = list(pool.map(benign_one, pick))
        report(res, "benign new releases (subsample)")
        hard = [r for r in rows if r.get("subset") == "hard"]
        with ProcessPoolExecutor(8) as pool:
            report(list(pool.map(benign_one, hard)), "benign hard cases")


if __name__ == "__main__":
    main()
