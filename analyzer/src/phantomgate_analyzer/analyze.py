"""Analyse one release: resolve, download, read archives, apply rules, score."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field

from . import ENGINE_VERSION
from .archive import ArchiveError, read
from .fetch import FetchError, Get, Release, download, http_get, resolve
from .rules import NPM_HOOKS, Context, Finding, context_for, files_run_by, scan, score, weight

PHANTOM_MESSAGE = ("This name was invented by AI models and registered after PhantomGate recorded it, so whoever "
                   "registered it may be counting on developers who install what an AI suggests.")


@dataclass
class Report:
    release: Release
    artifacts: list[dict] = field(default_factory=list)   # filename, kind, sha256, bytes
    findings: list[Finding] = field(default_factory=list)
    level: str = "unknown"
    score: float = 0.0
    reasons: list[dict] = field(default_factory=list)
    engine: str = ENGINE_VERSION

    @property
    def has_install_hooks(self) -> bool:
        return any(f.signal in ("install_hook", "pth_exec") for f in self.findings)


def analyse(ecosystem: str, name: str, version: str | None = None, phantom: bool = False,
            get: Get = http_get) -> Report:
    """Raises FetchError when no archive could be read (a retryable job failure)."""
    rel = resolve(ecosystem, name, version, get)
    if not rel.artifacts:
        raise FetchError("the release has no downloadable archive")
    blobs = []
    for a in rel.artifacts:
        data, sha = download(a, get)
        blobs.append((a.filename, a.kind, data, sha))
    return _analyse_blobs(rel, blobs, phantom)


def analyse_archives(ecosystem: str, name: str, version: str, files: list[tuple[str, bytes]],
                     password: bytes | None = None, root: str | None = None,
                     has_wheel: bool | None = None, install_scripts: dict[str, str] | None = None,
                     phantom: bool = False) -> Report:
    """Analyse archives already in memory, for releases the registry no longer serves.

    Used by the benchmark on known-malicious samples, with the same rules and scoring as
    analyse(). Pass what the registry said when it is known: `install_scripts` (npm's manifest
    scripts; otherwise the tarball's package.json is used) and `has_wheel` (whether the PyPI
    release shipped a wheel; otherwise inferred from the archives given). `password` opens
    encrypted zips and `root` selects the package directory inside one; nothing is extracted
    or written either way.
    """
    if has_wheel is None:
        has_wheel = any(fn.lower().endswith(".whl") for fn, _ in files)
    rel = Release(ecosystem, name, version, None, has_wheel=has_wheel,
                  install_scripts={k: v for k, v in (install_scripts or {}).items() if k in NPM_HOOKS and isinstance(v, str)})
    blobs = [(fn, _kind(ecosystem, fn), data, hashlib.sha256(data).hexdigest()) for fn, data in files]
    if not blobs:
        raise FetchError("no archive given")
    return _analyse_blobs(rel, blobs, phantom, password, root)


def _kind(ecosystem: str, filename: str) -> str:
    if ecosystem == "npm":
        return "npm"
    return "wheel" if filename.lower().endswith(".whl") else "sdist"


def _analyse_blobs(rel: Release, blobs: list[tuple[str, str, bytes, str]], phantom: bool,
                   password: bytes | None = None, root: str | None = None) -> Report:
    rep = Report(rel)
    seen: set[tuple] = set()
    read_any = False
    for filename, kind, data, sha in blobs:
        rep.artifacts.append({"filename": filename, "kind": kind, "sha256": sha, "bytes": len(data)})
        try:
            listing = read(data, filename, password, root)
        except ArchiveError as e:
            rep.findings.append(Finding("archive_anomaly", "The archive could not be read safely.", filename, 0, str(e)))
            continue
        read_any = True
        ctx = context_for(rel.ecosystem, listing, has_wheel=rel.has_wheel)
        _merge_manifest_hooks(ctx, rel, set(listing.names))
        for f in scan(listing, ctx):
            key = (f.signal, f.file, f.install_time)
            if key not in seen:
                seen.add(key)
                if kind == "wheel" and f.file:
                    f.file = f"{filename}:{f.file}"
                rep.findings.append(f)
    if not read_any and not rep.findings:
        raise FetchError("no archive could be read")

    rep.level, rep.score, rep.reasons = score(rep.findings)
    if phantom:
        rep.reasons.insert(0, {"signal": "phantom_match", "weight": 60, "message": PHANTOM_MESSAGE})
        if rep.level != "block":
            # A registered phantom stays at the top of caution even when its code looks clean:
            # the name itself is the warning, and clean code today can change in the next version.
            rep.level, rep.score = "caution", 69.0
    return rep


def _merge_manifest_hooks(ctx: Context, rel: Release, names: set[str]) -> None:
    """npm: the registry's manifest is what npm actually runs; trust it over the tarball copy."""
    for hook, cmd in rel.install_scripts.items():
        ctx.hooks.setdefault(hook, cmd)
        ctx.install_files |= files_run_by(cmd, names)


def to_payload(rep: Report, job_id: int | None, package_id: int | None) -> dict:
    """The record_analysis() argument."""
    return {
        "job_id": job_id,
        "package_id": package_id,
        "ecosystem": rep.release.ecosystem,
        "name": rep.release.name,
        "version": rep.release.version,
        "published_at": rep.release.published_at,
        "has_install_hooks": rep.has_install_hooks,
        "artifact_sha256": rep.artifacts[0]["sha256"] if rep.artifacts else None,
        "artifacts": rep.artifacts,
        "signals": [{"kind": f.signal, "weight": weight(f), "evidence": f.as_dict()} for f in rep.findings],
        "verdict": {"level": rep.level, "score": rep.score, "reasons": rep.reasons},
        "engine_version": rep.engine,
    }
