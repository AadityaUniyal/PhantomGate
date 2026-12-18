"""Is a watched name on PyPI or npm yet? If so, what does the registry say about it?

Reads public metadata only; never downloads package files.
"""

from __future__ import annotations

import json
import random
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field

from . import USER_AGENT

MAX_BODY = 16 << 20  # npm documents for brand-new packages are small; cap anything odd

# fetch(url, accept) -> (status, body). body is None unless status is 200.
Fetch = Callable[[str, str], tuple[int, bytes | None]]


def http_fetch(url: str, accept: str) -> tuple[int, bytes | None]:
    req = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read(MAX_BODY + 1)
    except urllib.error.HTTPError as e:
        return e.code, None


def normalize(ecosystem: str, name: str) -> str:
    """PEP 503 for PyPI, lower-case for npm (matches the database and the CLI)."""
    if ecosystem == "pypi":
        return re.sub(r"[-_.]+", "-", name.lower())
    return name.lower()


@dataclass
class Observation:
    exists: bool
    meta: dict = field(default_factory=dict)  # registry facts, only when exists


class Registry:
    def __init__(self, fetch: Fetch = http_fetch, attempts: int = 3, backoff: float = 1.0,
                 sleep: Callable[[float], None] = time.sleep):
        self.fetch = fetch
        self.attempts = attempts
        self.backoff = backoff
        self.sleep = sleep

    def _get(self, url: str, accept: str) -> tuple[int, bytes | None] | None:
        """200/404 answers, or None when the registry could not answer (after retries)."""
        status = None
        for attempt in range(self.attempts):
            if attempt:
                base = self.backoff * (8 if status == 429 else 1)
                self.sleep(base * 2 ** (attempt - 1) * (0.5 + random.random() / 2))
            try:
                status, body = self.fetch(url, accept)
            except (urllib.error.URLError, TimeoutError, OSError):
                status = None
                continue
            if status in (200, 404, 410):
                return status, body
        return None

    def observe(self, ecosystem: str, name: str) -> Observation | None:
        """Observation, or None when the registry could not answer."""
        return self._pypi(name) if ecosystem == "pypi" else self._npm(name)

    def _pypi(self, name: str) -> Observation | None:
        n = urllib.parse.quote(normalize("pypi", name))
        # The simple index answers for every project, even one with no files yet.
        got = self._get(f"https://pypi.org/simple/{n}/", "application/vnd.pypi.simple.v1+json")
        if got is None:
            return None
        if got[0] != 200:
            return Observation(False)
        meta: dict = {"name": name}
        info = self._get(f"https://pypi.org/pypi/{n}/json", "application/json")
        if info and info[0] == 200 and info[1]:
            try:
                meta.update(pypi_meta(json.loads(info[1])))
            except ValueError:
                pass
        return Observation(True, meta)

    def _npm(self, name: str) -> Observation | None:
        escaped = urllib.parse.quote(normalize("npm", name), safe="@")
        got = self._get(f"https://registry.npmjs.org/{escaped}", "application/json")
        if got is None:
            return None
        if got[0] != 200:
            return Observation(False)
        meta: dict = {"name": name}
        try:
            meta.update(npm_meta(json.loads(got[1] or b"{}")))
        except ValueError:
            pass
        return Observation(True, meta)


def pypi_meta(doc: dict) -> dict:
    info = doc.get("info") or {}
    uploads = [f.get("upload_time_iso_8601") for files in (doc.get("releases") or {}).values()
               for f in files if f.get("upload_time_iso_8601")]
    urls = info.get("project_urls") or {}
    repo = next((u for k, u in urls.items() if k.lower() in ("source", "source code", "repository", "code", "github")), None)
    return _clean({
        "name": info.get("name"),
        "latest_version": info.get("version"),
        "registry_created_at": min(uploads) if uploads else None,
        "repository_url": repo,
    })


def npm_meta(doc: dict) -> dict:
    t = doc.get("time") or {}
    repo = doc.get("repository")
    if isinstance(repo, dict):
        repo = repo.get("url")
    maint = doc.get("maintainers")
    return _clean({
        "name": doc.get("name"),
        "latest_version": (doc.get("dist-tags") or {}).get("latest"),
        "registry_created_at": t.get("created"),
        "maintainer_count": len(maint) if isinstance(maint, list) else None,
        "repository_url": repo if isinstance(repo, str) else None,
    })


def _clean(d: dict) -> dict:
    return {k: v for k, v in d.items() if v not in (None, "")}
