"""Resolve a release on PyPI or npm and download its archives into memory.

Every download is size-capped and checked against the hash the registry publishes
(PyPI sha256, npm sha512 integrity or sha1 shasum). Nothing is written to disk.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass, field

from . import USER_AGENT

MAX_DOWNLOAD = 50 << 20
ALLOWED_HOSTS = ("files.pythonhosted.org", "registry.npmjs.org")

Get = Callable[[str, int], bytes | None]  # (url, max bytes) -> body, or None on 404


class FetchError(Exception):
    pass


def http_get(url: str, limit: int) -> bytes | None:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json, */*"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read(limit + 1)
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return None
        raise FetchError(f"HTTP {e.code}") from None
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise FetchError(f"network error: {type(e).__name__}") from None
    if len(body) > limit:
        raise FetchError(f"response larger than {limit >> 20} MB")
    return body


@dataclass
class Artifact:
    filename: str
    url: str
    kind: str                      # sdist | wheel | npm
    digest: tuple[str, str]        # (algorithm, expected hex digest)
    size: int | None = None


@dataclass
class Release:
    ecosystem: str
    name: str
    version: str
    published_at: str | None
    artifacts: list[Artifact] = field(default_factory=list)
    has_wheel: bool = True
    install_scripts: dict[str, str] = field(default_factory=dict)  # npm manifest scripts


def _json(get: Get, url: str) -> dict | None:
    body = get(url, 32 << 20)
    if body is None:
        return None
    try:
        return json.loads(body)
    except ValueError:
        raise FetchError("registry returned invalid JSON") from None


def _pick_wheel(wheels: list[dict]) -> dict:
    """A pure-Python wheel if there is one, else the first; compiled wheels hold the same Python code."""
    for w in wheels:
        if w["filename"].endswith("-none-any.whl"):
            return w
    return wheels[0]


def resolve(ecosystem: str, name: str, version: str | None, get: Get = http_get) -> Release:
    if ecosystem == "pypi":
        q = urllib.parse.quote(re.sub(r"[-_.]+", "-", name.lower()))
        doc = _json(get, f"https://pypi.org/pypi/{q}/{urllib.parse.quote(version)}/json" if version
                    else f"https://pypi.org/pypi/{q}/json")
        if doc is None:
            raise FetchError("release not found on PyPI")
        info, files = doc.get("info") or {}, [f for f in doc.get("urls") or [] if not f.get("yanked")]
        rel = Release("pypi", info.get("name") or name, info.get("version") or version or "",
                      min((f["upload_time_iso_8601"] for f in files if f.get("upload_time_iso_8601")), default=None))
        sdists = [f for f in files if f.get("packagetype") == "sdist"]
        wheels = [f for f in files if f.get("packagetype") == "bdist_wheel"]
        rel.has_wheel = bool(wheels)
        for f in ([sdists[0]] if sdists else []) + ([_pick_wheel(wheels)] if wheels else []):
            rel.artifacts.append(Artifact(f["filename"], f["url"], "sdist" if f in sdists else "wheel",
                                          ("sha256", (f.get("digests") or {}).get("sha256", "")), f.get("size")))
        return rel

    escaped = urllib.parse.quote(name.lower(), safe="@")
    doc = _json(get, f"https://registry.npmjs.org/{escaped}/{urllib.parse.quote(version or 'latest', safe='')}")
    if doc is None:
        raise FetchError("release not found on npm")
    dist = doc.get("dist") or {}
    rel = Release("npm", doc.get("name") or name, doc.get("version") or version or "", None)
    rel.install_scripts = {k: v for k, v in (doc.get("scripts") or {}).items()
                           if k in ("preinstall", "install", "postinstall") and isinstance(v, str)}
    if dist.get("tarball"):
        integrity = dist.get("integrity", "")
        if integrity.startswith("sha512-"):
            digest = ("sha512", base64.b64decode(integrity[7:]).hex())
        else:
            digest = ("sha1", dist.get("shasum", ""))
        rel.artifacts.append(Artifact(dist["tarball"].rsplit("/", 1)[-1], dist["tarball"], "npm", digest,
                                      dist.get("unpackedSize")))
    return rel


def download(a: Artifact, get: Get = http_get) -> tuple[bytes, str]:
    """Archive bytes and their sha256. Refuses other hosts and digest mismatches."""
    host = urllib.parse.urlsplit(a.url).hostname or ""
    if urllib.parse.urlsplit(a.url).scheme != "https" or host not in ALLOWED_HOSTS:
        raise FetchError(f"refusing to download from {host or 'an unknown host'}")
    if a.size and a.kind != "npm" and a.size > MAX_DOWNLOAD:
        raise FetchError(f"{a.kind} larger than {MAX_DOWNLOAD >> 20} MB")
    body = get(a.url, MAX_DOWNLOAD)
    if body is None:
        raise FetchError("archive not found")
    algo, expected = a.digest
    if not expected:
        raise FetchError("registry published no digest for this archive")
    actual = hashlib.new(algo, body).hexdigest()
    if actual != expected.lower():
        raise FetchError("archive digest does not match the registry")
    return body, hashlib.sha256(body).hexdigest()
