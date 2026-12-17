"""Could an outsider register a phantom name? Registry rules that would refuse it.

A phantom is only a squatting target if someone other than its rightful owner can publish
it. Registries refuse some names outright; this module checks the rules that are public:

  scope_held  npm: the @scope already belongs to a user or organisation.
  stdlib      PyPI: the name collides with a Python standard-library module
              (warehouse check_project_name, list in pypi_stdlib.txt).
  similar     PyPI or unscoped npm: an existing package has the same name once
              separators are removed (PyPI also folds o->0 and i/l->1). PyPI calls it
              "too similar to an existing project"; npm blocks punctuation-only variants.
  open        none of the checked rules applies.
  unknown     a check could not be answered.

"open" is an upper bound: PyPI also keeps a private list of prohibited names, and npm's
similarity check is not fully documented, so some "open" names may still be refused.
"""

from __future__ import annotations

import gzip
import json
import os
import re
import tempfile
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from functools import lru_cache
from importlib import resources

from . import USER_AGENT
from .extract import normalize
from .registry import npm_scope

OPEN, SCOPE_HELD, STDLIB, SIMILAR, UNKNOWN = "open", "scope_held", "stdlib", "similar", "unknown"
STATUSES = (OPEN, SCOPE_HELD, STDLIB, SIMILAR, UNKNOWN)
BLOCKED = frozenset({SCOPE_HELD, STDLIB, SIMILAR})

PYPI_INDEX_URL = "https://pypi.org/simple/"
PYPI_INDEX_MAX_AGE = 86400

Key = tuple[str, str]


@dataclass(frozen=True)
class Claim:
    status: str
    similar_to: str | None = None  # the existing package a "similar" name collides with

    @property
    def blocked(self) -> bool:
        return self.status in BLOCKED


@lru_cache(maxsize=1)
def pypi_stdlib_names() -> frozenset[str]:
    text = resources.files(__package__).joinpath("pypi_stdlib.txt").read_text(encoding="utf-8")
    return frozenset(line.strip() for line in text.splitlines() if line.strip() and not line.startswith("#"))


def is_pypi_stdlib(name: str) -> bool:
    return normalize("pypi", name) in pypi_stdlib_names()


def ultranormalize(name: str) -> str:
    """PyPI's ultranormalize_name(): drop . _ -, fold l/i to 1 and o to 0, lowercase."""
    s = re.sub(r"[._-]", "", name)
    s = re.sub(r"[lLiI]", "1", s)
    s = re.sub(r"[oO]", "0", s)
    return s.lower()


def separator_free(ecosystem: str, name: str) -> str | None:
    """The name with . _ - removed, when that differs from the name and is worth probing.

    If a package by that spelling exists, the registry refuses this name as too similar.
    Not for scoped npm names: who can publish those depends on the scope, not the spelling."""
    if ecosystem == "npm" and npm_scope(name):
        return None
    stripped = re.sub(r"[._-]", "", name).lower()
    if not stripped or stripped == normalize(ecosystem, name):
        return None
    return stripped


class PyPIIndex:
    """Every project name on PyPI, keyed by ultranormalized form, for the exact "too similar" rule."""

    def __init__(self, names: list[str], fetched_at: float):
        self.fetched_at = fetched_at
        self.by_ultra: dict[str, list[str]] = {}
        for n in names:
            self.by_ultra.setdefault(ultranormalize(n), []).append(n)

    def similar(self, name: str) -> str | None:
        """An existing project PyPI would call too similar to `name` (not `name` itself)."""
        own = normalize("pypi", name)
        for existing in self.by_ultra.get(ultranormalize(name), ()):
            if normalize("pypi", existing) != own:
                return existing
        return None

    @classmethod
    def load(cls, cache_path: str, fetch: Callable[[], list[str]] | None = None,
             now: Callable[[], float] = time.time, max_age: float = PYPI_INDEX_MAX_AGE) -> PyPIIndex:
        if os.path.exists(cache_path):
            try:
                with gzip.open(cache_path, "rt", encoding="utf-8") as f:
                    d = json.load(f)
                if now() - d["fetched_at"] < max_age:
                    return cls(d["names"], d["fetched_at"])
            except (OSError, ValueError, KeyError):
                pass
        names = (fetch or fetch_pypi_index)()
        fetched_at = now()
        d = os.path.dirname(os.path.abspath(cache_path))
        os.makedirs(d, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=d, prefix=".pypi-index-", suffix=".tmp")
        os.close(fd)
        with gzip.open(tmp, "wt", encoding="utf-8") as f:
            json.dump({"fetched_at": fetched_at, "names": names}, f)
        os.replace(tmp, cache_path)
        return cls(names, fetched_at)


def fetch_pypi_index() -> list[str]:
    """All project names from PyPI's simple index (JSON form, PEP 691); about 10 MB gzipped."""
    req = urllib.request.Request(PYPI_INDEX_URL, headers={
        "Accept": "application/vnd.pypi.simple.v1+json",
        "Accept-Encoding": "gzip",
        "User-Agent": USER_AGENT,
    })
    with urllib.request.urlopen(req, timeout=300) as resp:
        raw = resp.read()
        if resp.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
    return [p["name"] for p in json.loads(raw)["projects"]]


def assess(
    key: Key,
    name: str,
    scope_owned: bool | None,
    variant_exists: dict[Key, bool | None],
    index: PyPIIndex | None = None,
) -> Claim:
    """Claim status of one phantom. `variant_exists` holds registry answers for separator_free() names."""
    ecosystem = key[0]
    if ecosystem == "npm" and npm_scope(name):
        return Claim({True: SCOPE_HELD, False: OPEN, None: UNKNOWN}[scope_owned])
    if ecosystem == "pypi" and is_pypi_stdlib(name):
        return Claim(STDLIB)
    if ecosystem == "pypi" and index is not None:
        hit = index.similar(name)
        return Claim(SIMILAR, hit) if hit else Claim(OPEN)
    variant = separator_free(ecosystem, name)
    if variant is None:
        return Claim(OPEN)
    exists = variant_exists.get((ecosystem, variant))
    if exists is None:
        return Claim(UNKNOWN)
    return Claim(SIMILAR, variant) if exists else Claim(OPEN)
