"""Read the members of a package archive in memory, with hard limits.

Nothing is extracted to disk, so path traversal ("../../etc/x"), absolute paths and links
cannot write anywhere; they are only noted as anomalies. Limits bound the work a hostile
archive can cause: member count, total declared size (stops decompression bombs before
they are read), and bytes read per member.
"""

from __future__ import annotations

import io
import posixpath
import tarfile
import zipfile
import zlib
from collections.abc import Iterator
from dataclasses import dataclass, field

MAX_MEMBERS = 20_000
MAX_TOTAL_SIZE = 256 << 20      # declared uncompressed bytes across all members
MAX_MEMBER_READ = 2 << 20       # bytes of one member that are scanned
MAX_RATIO = 200                 # zip: declared size / compressed size

# Text files worth scanning. Binary files are listed but not read.
SCANNED_SUFFIXES = (
    ".py", ".pyw", ".pth", ".js", ".cjs", ".mjs", ".ts", ".cts", ".mts", ".jsx", ".tsx",
    ".json", ".sh", ".bash", ".bat", ".cmd", ".ps1", ".cfg", ".toml", ".txt", ".vbs",
)
SCANNED_NAMES = ("setup.py", "package.json", "binding.gyp", "Makefile")


class ArchiveError(Exception):
    """The archive is unreadable or exceeds a limit; analysis reports it as a finding."""


@dataclass
class Member:
    path: str           # normalized, archive root stripped ("package/" or "name-1.0/")
    data: bytes         # first MAX_MEMBER_READ bytes
    size: int           # declared size
    truncated: bool = False


@dataclass
class Listing:
    members: list[Member] = field(default_factory=list)   # scanned text members
    names: list[str] = field(default_factory=list)        # every regular file
    anomalies: list[str] = field(default_factory=list)    # links, traversal, absolute paths


def wanted(path: str) -> bool:
    base = posixpath.basename(path)
    return base in SCANNED_NAMES or base.lower().endswith(SCANNED_SUFFIXES)


def _clean(path: str, listing: Listing) -> str:
    p = path.replace("\\", "/")
    if p.startswith("/") or (len(p) > 1 and p[1] == ":"):
        listing.anomalies.append(f"absolute path in archive: {p[:120]}")
    norm = posixpath.normpath(p.lstrip("/"))
    if norm == ".." or norm.startswith("../"):
        listing.anomalies.append(f"path escapes the archive root: {p[:120]}")
    return norm


def _strip_root(paths: list[str]) -> str:
    """sdists and npm tarballs wrap everything in one directory; drop it for readable paths."""
    tops = {p.split("/", 1)[0] for p in paths if "/" in p}
    return tops.pop() + "/" if len(tops) == 1 and all("/" in p for p in paths) else ""


def read(data: bytes, filename: str, password: bytes | None = None, root: str | None = None) -> Listing:
    """`password` opens an encrypted zip (malware samples are stored that way); still in memory.

    `root` names the package's directory inside the archive ("a/b/package/"): only members under
    it are read, with the prefix removed. Without it, a single wrapping directory is stripped.
    """
    lower = filename.lower()
    if lower.endswith((".whl", ".zip", ".egg")):
        return _read_zip(data, password, root)
    if lower.endswith((".tar.gz", ".tgz", ".tar.bz2", ".tar.xz", ".tar")):
        return _read_tar(data)
    raise ArchiveError(f"unsupported archive type: {filename.rsplit('.', 1)[-1]}")


def _read_zip(data: bytes, password: bytes | None = None, given_root: str | None = None) -> Listing:
    listing = Listing()
    try:
        zf = zipfile.ZipFile(io.BytesIO(data))
        if password:
            zf.setpassword(password)
        infos = zf.infolist()
    except (zipfile.BadZipFile, OSError, ValueError) as e:
        raise ArchiveError(f"unreadable zip: {type(e).__name__}") from None
    if len(infos) > MAX_MEMBERS:
        raise ArchiveError(f"too many members ({len(infos)})")
    if sum(i.file_size for i in infos) > MAX_TOTAL_SIZE:
        raise ArchiveError("declared uncompressed size exceeds the limit")
    files = [i for i in infos if not i.is_dir()]
    if given_root is not None:
        files = [i for i in files if i.filename.startswith(given_root)]
    root = given_root if given_root is not None else _strip_root([i.filename for i in files])
    for i in files:
        path = _clean(i.filename, listing)
        if (i.external_attr >> 16) & 0o170000 == 0o120000:
            listing.anomalies.append(f"symbolic link: {path[:120]}")
            continue
        if i.compress_size and i.file_size / i.compress_size > MAX_RATIO and i.file_size > 1 << 20:
            listing.anomalies.append(f"extreme compression ratio: {path[:120]}")
            continue
        rel = path[len(root):] if root and path.startswith(root) else path
        listing.names.append(rel)
        if wanted(rel):
            try:
                with zf.open(i) as f:
                    body = f.read(MAX_MEMBER_READ + 1)
            except (zipfile.BadZipFile, OSError, ValueError, NotImplementedError, RuntimeError) as e:
                listing.anomalies.append(f"unreadable member {rel[:120]}: {type(e).__name__}")
                continue
            listing.members.append(Member(rel, body[:MAX_MEMBER_READ], i.file_size, len(body) > MAX_MEMBER_READ))
    return listing


def _read_tar(data: bytes) -> Listing:
    listing = Listing()
    try:
        tf = tarfile.open(fileobj=io.BytesIO(data), mode="r:*")
    except (tarfile.TarError, OSError, EOFError) as e:
        raise ArchiveError(f"unreadable tar: {type(e).__name__}") from None
    raw: list[tuple[str, bytes, int, bool]] = []
    total = count = 0
    try:
        for ti in tf:  # streams; a member is only decompressed when read or skipped
            count += 1
            total += max(ti.size, 0)
            if count > MAX_MEMBERS:
                raise ArchiveError(f"too many members (> {MAX_MEMBERS})")
            if total > MAX_TOTAL_SIZE:
                raise ArchiveError("declared uncompressed size exceeds the limit")
            path = _clean(ti.name, listing)
            if ti.issym() or ti.islnk():
                listing.anomalies.append(f"link in archive: {path[:120]} -> {ti.linkname[:120]}")
                continue
            if not ti.isfile():
                if not ti.isdir():
                    listing.anomalies.append(f"special file in archive: {path[:120]}")
                continue
            body = b""
            if wanted(path):
                f = tf.extractfile(ti)  # file-like over the in-memory stream; nothing touches disk
                body = f.read(MAX_MEMBER_READ + 1) if f else b""
            raw.append((path, body, ti.size, len(body) > MAX_MEMBER_READ))
    except (tarfile.TarError, OSError, EOFError, zlib.error) as e:
        raise ArchiveError(f"corrupt tar: {type(e).__name__}") from None
    root = _strip_root([p for p, *_ in raw])
    for path, body, size, trunc in raw:
        rel = path[len(root):] if root and path.startswith(root) else path
        listing.names.append(rel)
        if wanted(rel):
            listing.members.append(Member(rel, body[:MAX_MEMBER_READ], size, trunc))
    return listing


def iter_text(listing: Listing) -> Iterator[tuple[Member, str]]:
    for m in listing.members:
        yield m, m.data.decode("utf-8", errors="replace")
