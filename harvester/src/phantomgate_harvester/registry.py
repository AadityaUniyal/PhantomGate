"""Does a package name exist on PyPI or npm? HEAD requests, cached on disk."""

from __future__ import annotations

import json
import os
import random
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor

from . import USER_AGENT
from .extract import normalize

Key = tuple[str, str]  # (ecosystem, normalized name)

# A name that exists rarely disappears; a missing name may be registered at any time
# (that is the attack), so "missing" is rechecked much sooner.
TTL_FOUND = 7 * 86400
TTL_MISSING = 6 * 3600


def registry_url(ecosystem: str, name: str) -> str:
    n = normalize(ecosystem, name)
    if ecosystem == "pypi":
        return f"https://pypi.org/simple/{urllib.parse.quote(n)}/"
    return "https://registry.npmjs.org/" + urllib.parse.quote(n, safe="@")


def npm_scope(name: str) -> str:
    """Scope of an npm name without the "@" ("@acme/widget" -> "acme"); "" when unscoped."""
    if not name.startswith("@") or "/" not in name:
        return ""
    return name[1:].split("/", 1)[0].lower()


def scope_url(scope: str) -> str:
    # The org endpoint answers for user scopes too: 200 (maybe an empty list) when someone
    # holds the scope, 404 "Scope not found" when nobody does.
    return f"https://registry.npmjs.org/-/org/{urllib.parse.quote(scope, safe='')}/package"


def head_status(url: str) -> int:
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.status
    except urllib.error.HTTPError as e:
        return e.code


class ExistenceChecker:
    """exists() answers True, False, or None when the registry could not be reached."""

    def __init__(
        self,
        cache_path: str | None,
        status: Callable[[str], int] = head_status,
        now: Callable[[], float] = time.time,
        workers: int = 8,
        attempts: int = 3,
        backoff: float = 0.5,
    ):
        self.cache_path = cache_path
        self.status = status
        self.now = now
        self.workers = workers
        self.attempts = attempts
        self.backoff = backoff
        self.cache: dict[str, dict] = {}
        if cache_path and os.path.exists(cache_path):
            try:
                with open(cache_path, encoding="utf-8") as f:
                    self.cache = json.load(f)
            except (OSError, ValueError):
                self.cache = {}

    def _cached(self, key: Key) -> bool | None:
        return self._fresh(f"{key[0]}:{key[1]}")

    def _fresh(self, cache_key: str) -> bool | None:
        e = self.cache.get(cache_key)
        if not e:
            return None
        ttl = TTL_FOUND if e["exists"] else TTL_MISSING
        return e["exists"] if self.now() - e["checked_at"] < ttl else None

    def _lookup(self, key: Key) -> bool | None:
        return self._probe(registry_url(*key))

    def _probe(self, url: str) -> bool | None:
        code = None
        for attempt in range(self.attempts):
            if attempt:
                # A rate limit (429) needs a much longer pause than a transient error.
                base = self.backoff * (8 if code == 429 else 1)
                time.sleep(base * 2 ** (attempt - 1) * (0.5 + random.random() / 2))
            code = None
            try:
                code = self.status(url)
            except (urllib.error.URLError, TimeoutError, OSError):
                continue
            if code in (200, 301, 302, 304):
                return True
            if code in (404, 410):
                return False
            # 429 / 5xx / anything else: retry, then give up as unknown
        return None

    def check_many(self, keys: Iterable[Key]) -> dict[Key, bool | None]:
        keys = sorted(set(keys))
        result: dict[Key, bool | None] = {}
        todo = []
        for k in keys:
            cached = self._cached(k)
            if cached is None:
                todo.append(k)
            else:
                result[k] = cached
        if todo:
            with ThreadPoolExecutor(max_workers=self.workers) as pool:
                for k, exists in zip(todo, pool.map(self._lookup, todo)):
                    result[k] = exists
                    if exists is not None:
                        self.cache[f"{k[0]}:{k[1]}"] = {"exists": exists, "checked_at": self.now()}
            self.save()
        return result

    def check_scopes(self, scopes: Iterable[str], workers: int = 2) -> dict[str, bool | None]:
        """Is each npm scope held by a user or organisation? True, False, or None if unknown.

        Fewer workers than check_many: the org endpoint rate-limits sooner than package lookups.
        """
        scopes = sorted({s.lower() for s in scopes if s})
        result: dict[str, bool | None] = {}
        todo = []
        for sc in scopes:
            cached = self._fresh(f"npm-scope:{sc}")
            if cached is None:
                todo.append(sc)
            else:
                result[sc] = cached
        if todo:
            with ThreadPoolExecutor(max_workers=workers) as pool:
                for sc, owned in zip(todo, pool.map(lambda x: self._probe(scope_url(x)), todo)):
                    result[sc] = owned
                    if owned is not None:
                        self.cache[f"npm-scope:{sc}"] = {"exists": owned, "checked_at": self.now()}
            self.save()
        return result

    def save(self) -> None:
        if not self.cache_path:
            return
        d = os.path.dirname(os.path.abspath(self.cache_path))
        os.makedirs(d, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=d, prefix=".existence-", suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(self.cache, f)
        os.replace(tmp, self.cache_path)
