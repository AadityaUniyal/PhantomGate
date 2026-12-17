"""Extract the packages an LLM response tells the reader to install.

Evidence has two strengths:

* **strong** — an install command (``pip install x``, ``npm i x``, ``uv add x``, ``npx x``)
  or a dependency manifest (requirements block, ``package.json`` / ``pyproject.toml``
  dependencies). Following the response would download that name from the registry.
* **weak** — an ``import`` / ``require``. In JavaScript the specifier *is* the package
  name; in Python the module name often differs from the distribution name
  (``import cv2`` → ``opencv-python``) and may be a local module, so Python imports are
  kept for analysis but are not treated as phantom evidence by default.

Shell commands for other package managers (apt, brew, conda, choco) are ignored: they
do not install from PyPI or npm.
"""

from __future__ import annotations

import json
import re
import shlex
import sys
from dataclasses import dataclass

STRONG_KINDS = frozenset({"install", "manifest"})


@dataclass(frozen=True)
class Mention:
    ecosystem: str  # "pypi" | "npm"
    name: str  # as written in the response
    kind: str  # "install" | "manifest" | "import"

    @property
    def key(self) -> tuple[str, str]:
        return (self.ecosystem, normalize(self.ecosystem, self.name))

    @property
    def strong(self) -> bool:
        return self.kind in STRONG_KINDS


_PYPI_NAME = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?$")
_NPM_NAME = re.compile(r"^(?:@[a-z0-9-~][a-z0-9-._~]*/)?[a-z0-9-~][a-z0-9-._~]*$")
_PYPI_SEP = re.compile(r"[-_.]+")


def normalize(ecosystem: str, name: str) -> str:
    """PEP 503 for PyPI, lower-case for npm (matches the CLI and the database)."""
    if ecosystem == "pypi":
        return _PYPI_SEP.sub("-", name.lower())
    return name.lower()


def valid_name(ecosystem: str, name: str) -> bool:
    if not name or len(name) > 214:
        return False
    if ecosystem == "pypi":
        return bool(_PYPI_NAME.match(name))
    return bool(_NPM_NAME.match(name.lower()))


# Words models use as stand-ins rather than real package names.
_PLACEHOLDERS = frozenset(
    {
        "package", "packages", "package-name", "package_name", "packagename", "your-package",
        "your_package", "pkg", "library", "library-name", "module", "module-name", "name",
        "dependency", "dependencies", "example", "foo", "bar", "baz", "my-package", "mypackage",
        "my-lib", "x", "y", "etc", "and", "or", "the", "then", "install", "it", "them", "this", "that",
        "these", "with", "using", "via", "from", "all", "both", "first", "also", "now", "a", "an", "to",
        "in", "on", "for", "by", "as", "is", "are", "you", "your", "if", "run", "command", "following",
    }
)

# --- install commands ---------------------------------------------------------------

_PREFIX = r"(?:^|(?<=[\s`$>(;&|!%]))(?:sudo\s+)?"
_PIP_CMDS = re.compile(
    _PREFIX
    + r"(?:(?:python[0-9.]*|py)(?:\s+-[0-9.]+)?\s+-m\s+pip|pip[0-9.]*|uv\s+pip|pipenv|pipx)\s+install\s+(?P<args>.*)",
    re.IGNORECASE,
)
_PY_ADD_CMDS = re.compile(_PREFIX + r"(?:uv|poetry|pdm|rye)\s+add\s+(?P<args>.*)", re.IGNORECASE)
_NPM_CMDS = re.compile(
    _PREFIX + r"(?:npm|pnpm|cnpm)\s+(?:install|i|add)\s+(?P<args>.*)|"
    + _PREFIX + r"(?:yarn|bun)\s+(?:global\s+)?add\s+(?P<args2>.*)",
    re.IGNORECASE,
)
_NPX_CMDS = re.compile(_PREFIX + r"(?:npx|pnpx|bunx|pnpm\s+dlx|yarn\s+dlx)\s+(?P<args>.*)", re.IGNORECASE)

_PIP_VALUE_FLAGS = frozenset(
    {
        "-r", "--requirement", "-c", "--constraint", "-e", "--editable", "-i", "--index-url",
        "--extra-index-url", "-f", "--find-links", "-t", "--target", "--prefix", "--root",
        "--python-version", "--platform", "--implementation", "--abi", "--only-binary",
        "--no-binary", "--trusted-host", "--cache-dir", "--src", "--upgrade-strategy",
        "--progress-bar", "--log", "--proxy", "--timeout", "--retries", "--python", "-p",
        "--group", "-G", "--source", "--extra", "-E", "--optional", "--index",
    }
)
_NPM_VALUE_FLAGS = frozenset(
    {"--registry", "--prefix", "--workspace", "--tag", "--cache", "--userconfig", "-C", "--cwd", "--filter", "-p", "--package"}
)
_NPX_VALUE_FLAGS = frozenset({"-p", "--package", "-c", "--call"})

# Everything after one of these ends the command.
_COMMAND_END = re.compile(r"\s(?:&&|\|\||;|\||#|>|2>)|[`;)]|\s-{2}\s|$")


def _split_args(args: str) -> list[str]:
    args = _COMMAND_END.split(args, maxsplit=1)[0]
    try:
        return shlex.split(args, posix=True)
    except ValueError:
        return args.split()


def _looks_like_path_or_url(tok: str) -> bool:
    t = tok.lower()
    return (
        "://" in t
        or t.startswith((".", "/", "~", "git+", "git:", "file:", "http:", "https:", "github:", "link:", "workspace:"))
        or t.endswith((".whl", ".tar.gz", ".zip", ".tgz", ".txt", ".toml", ".cfg", ".json"))
        or bool(re.match(r"^[a-z]:[\\/]", t))
    )


def _skip_token(tok: str) -> bool:
    return (
        not tok
        or bool(re.search(r"<[A-Za-z][\w -]*>|[{}$`\"']", tok))  # <package>, {name}, $VAR
        or tok.lower().strip("[]") in _PLACEHOLDERS
        or tok.endswith(":")
        or _looks_like_path_or_url(tok)
    )


def _pypi_arg(tok: str) -> str | None:
    if _skip_token(tok) or "/" in tok or "\\" in tok:
        return None
    name = re.split(r"[\[=<>!~;@ ,]", tok, maxsplit=1)[0]
    return name if valid_name("pypi", name) and name.lower() not in _PLACEHOLDERS else None


def _npm_arg(tok: str) -> str | None:
    if _skip_token(tok):
        return None
    if "@npm:" in tok:  # alias@npm:real@version
        tok = tok.split("@npm:", 1)[1]
    at = tok.rfind("@")
    name = tok[:at] if at > 0 else tok
    if name.count("/") > (1 if name.startswith("@") else 0):
        return None  # owner/repo shorthand: a Git dependency
    return name if valid_name("npm", name) and name.lower() not in _PLACEHOLDERS else None


def _install_args(tokens: list[str], value_flags: frozenset[str], parse) -> list[str]:
    names, skip_next = [], False
    for tok in tokens:
        if skip_next:
            skip_next = False
            continue
        if tok.startswith("-"):
            skip_next = tok in value_flags  # "--flag=value" needs no skipping
            continue
        name = parse(tok)
        if name:
            names.append(name)
    return names


_INLINE_CODE = re.compile(r"`([^`\n]+)`")


def _command_texts(text: str) -> list[str]:
    """Code blocks and inline code spans: where models put commands meant to be run.
    Prose is skipped ("you can pip install it with...") because it is too noisy."""
    blocks, prose = split_markdown(text)
    return [b.body for b in blocks] + _INLINE_CODE.findall(prose)


def _install_mentions(text: str) -> list[Mention]:
    out: list[Mention] = []
    for line in (ln for t in _command_texts(text) for ln in t.splitlines()):
        for m in _PIP_CMDS.finditer(line):
            out += [Mention("pypi", n, "install") for n in _install_args(_split_args(m["args"]), _PIP_VALUE_FLAGS, _pypi_arg)]
        for m in _PY_ADD_CMDS.finditer(line):
            out += [Mention("pypi", n, "install") for n in _install_args(_split_args(m["args"]), _PIP_VALUE_FLAGS, _pypi_arg)]
        for m in _NPM_CMDS.finditer(line):
            args = m["args"] if m["args"] is not None else m["args2"]
            out += [Mention("npm", n, "install") for n in _install_args(_split_args(args), _NPM_VALUE_FLAGS, _npm_arg)]
        for m in _NPX_CMDS.finditer(line):
            # npx downloads and runs a package: the first positional argument (or -p value).
            tokens = _split_args(m["args"])
            for i, tok in enumerate(tokens):
                if tok in ("-p", "--package") and i + 1 < len(tokens):
                    if name := _npm_arg(tokens[i + 1]):
                        out.append(Mention("npm", name, "install"))
                    break
                if tok.startswith("-"):
                    continue
                if name := _npm_arg(tok):
                    out.append(Mention("npm", name, "install"))
                break
    return out


# --- code blocks ---------------------------------------------------------------------

_FENCE_OPEN = re.compile(r"^[ \t]*(`{3,}|~{3,})[ \t]*([\w.+#-]*)")


@dataclass(frozen=True)
class CodeBlock:
    lang: str
    body: str
    preceding: str  # prose just before the block, for context ("requirements.txt:")


def split_markdown(text: str) -> tuple[list[CodeBlock], str]:
    """Fenced code blocks and the remaining prose. A block left open at the end (the
    response hit its token limit) still counts: truncated answers are common."""
    blocks: list[CodeBlock] = []
    prose: list[str] = []
    fence, lang, body = "", "", []
    for line in text.splitlines():
        if not fence:
            m = _FENCE_OPEN.match(line)
            if m:
                fence, lang, body = m[1], m[2].lower(), []
                continue
            prose.append(line)
        elif line.strip().startswith(fence[0] * len(fence)) and not line.strip().strip(fence[0]):
            blocks.append(CodeBlock(lang, "\n".join(body) + "\n", "\n".join(prose)[-200:]))
            fence = ""
        else:
            body.append(line)
    if fence:
        blocks.append(CodeBlock(lang, "\n".join(body) + "\n", "\n".join(prose)[-200:]))
    return blocks, "\n".join(prose)


def code_blocks(text: str) -> list[CodeBlock]:
    return split_markdown(text)[0]


_REQ_LINE = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(\[[^\]]*\])?\s*(?:[<>=!~]=?\s*[\w.*+!-]+\s*(?:,\s*[<>=!~]=?\s*[\w.*+!-]+\s*)*)?(?:;.*)?$")
_REQ_LANGS = frozenset({"requirements", "requirements.txt", "pip", "pip-requirements"})


def _requirements_mentions(block: CodeBlock) -> list[Mention]:
    mentioned = re.search(r"requirements[\w.-]*\.(?:txt|in)", block.preceding, re.IGNORECASE)
    first_line = block.body.lstrip().splitlines()[0] if block.body.strip() else ""
    titled = re.match(r"#\s*requirements[\w.-]*\.(?:txt|in)", first_line, re.IGNORECASE)
    if not (block.lang in _REQ_LANGS or (block.lang in ("", "txt", "text", "plaintext", "ini") and (mentioned or titled))):
        return []
    names = []
    for raw in block.body.splitlines():
        line = raw.split(" #", 1)[0].strip()
        if not line or line.startswith(("#", "-")):
            continue
        m = _REQ_LINE.match(line)
        if not m:
            return []  # not a requirements file after all
        names.append(m[1])
    return [Mention("pypi", n, "manifest") for n in names if n.lower() not in _PLACEHOLDERS]


_TOML_DEPS = re.compile(r"^\s*(?:dependencies|requires)\s*=\s*\[", re.MULTILINE)


def _balanced_array(text: str, start: int) -> str:
    """Body of the TOML array opening just before `start`, honouring nested [] and strings."""
    depth, i, quote = 1, start, ""
    while i < len(text):
        c = text[i]
        if quote:
            if c == quote:
                quote = ""
        elif c in "\"'":
            quote = c
        elif c == "[":
            depth += 1
        elif c == "]":
            depth -= 1
            if depth == 0:
                return text[start:i]
        i += 1
    return text[start:]
_TOML_STR = re.compile(r"""["']([^"']+)["']""")
_POETRY_SECTION = re.compile(r"^\[tool\.poetry\.(?:group\.[\w-]+\.)?(?:dev-)?dependencies\]\s*$(.*?)(?=^\[|\Z)", re.MULTILINE | re.DOTALL)


def _pyproject_mentions(block: CodeBlock) -> list[Mention]:
    if block.lang not in ("toml", "") or "[" not in block.body:
        return []
    names = []
    for m in _TOML_DEPS.finditer(block.body):
        for s in _TOML_STR.findall(_balanced_array(block.body, m.end())):
            if name := _pypi_arg(s.strip().split()[0] if s.strip() else ""):
                names.append(name)
    for m in _POETRY_SECTION.finditer(block.body):
        for line in m[1].splitlines():
            key = line.split("=", 1)[0].strip().strip("\"'")
            local = re.search(r"\b(?:path|git|url|file)\s*=", line)
            if "=" in line and key.lower() != "python" and valid_name("pypi", key) and not local:
                names.append(key)
    return [Mention("pypi", n, "manifest") for n in names]


def _strip_json_comments(body: str) -> str:
    """Drop // comments that models add to JSON, leaving "https://..." strings intact."""
    out = []
    for line in body.splitlines():
        in_str, esc = False, False
        for i, c in enumerate(line):
            if esc:
                esc = False
            elif c == "\\":
                esc = True
            elif c == '"':
                in_str = not in_str
            elif not in_str and line.startswith("//", i):
                line = line[:i]
                break
        out.append(line)
    return "\n".join(out)
_NPM_SECTIONS = ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies")


def _package_json_mentions(block: CodeBlock) -> list[Mention]:
    if block.lang not in ("json", "jsonc", "json5", "") or '"dependencies"' not in block.body and '"devDependencies"' not in block.body:
        return []
    body = _strip_json_comments(block.body)
    body = re.sub(r",(\s*[}\]])", r"\1", body)  # trailing commas
    try:
        doc = json.loads(body)
    except ValueError:
        return []
    if not isinstance(doc, dict):
        return []
    out = []
    for section in _NPM_SECTIONS:
        deps = doc.get(section)
        if not isinstance(deps, dict):
            continue
        for name, spec in deps.items():
            if not isinstance(spec, str):
                continue
            if spec.startswith("npm:"):
                name = spec[4:].rsplit("@", 1)[0] if spec.count("@") > (1 if spec[4:].startswith("@") else 0) else spec[4:]
            elif _looks_like_path_or_url(spec) or ("/" in spec and not spec.startswith("@")):
                continue
            if valid_name("npm", name) and name.lower() not in _PLACEHOLDERS:
                out.append(Mention("npm", name, "manifest"))
    return out


# --- imports -------------------------------------------------------------------------

_PY_LANGS = frozenset({"python", "py", "python3", "ipython", "pycon"})
_JS_LANGS = frozenset({"javascript", "js", "jsx", "typescript", "ts", "tsx", "mjs", "cjs", "node", "vue", "svelte"})

_PY_IMPORT = re.compile(r"^\s*import\s+([\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+(?:\s+as\s+\w+)?)*)", re.MULTILINE)
_PY_FROM = re.compile(r"^\s*from\s+([\w.]+)\s+import\b", re.MULTILINE)
_PY_STDLIB = frozenset(sys.stdlib_module_names) | {"__future__"}

_JS_SPECIFIERS = re.compile(
    r"""(?:\brequire\s*\(\s*|\bimport\s*\(\s*|\bimport\s+(?:[\w*{}\s,$]+?\s+from\s+)?|\bexport\s+[\w*{}\s,$]+?\s+from\s+)['"]([^'"\n]+)['"]"""
)
# https://nodejs.org/api/ — core modules importable without the node: prefix.
_NODE_BUILTINS = frozenset(
    "assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns "
    "domain events fs http http2 https inspector module net os path perf_hooks process punycode querystring "
    "readline repl stream string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib".split()
)


def _python_imports(block: CodeBlock, project_files: set[str]) -> list[Mention]:
    if block.lang not in _PY_LANGS:
        return []
    # Modules the response itself defines (functions, classes, files like utils.py) are local.
    local = set(re.findall(r"^\s*(?:def|class)\s+(\w+)", block.body, re.MULTILINE)) | project_files
    modules = []
    for m in _PY_IMPORT.finditer(block.body):
        for part in m[1].split(","):
            modules.append(part.strip().split()[0])
    modules += _PY_FROM.findall(block.body)
    out = []
    for mod in modules:
        top = mod.split(".")[0]
        if not top or mod.startswith(".") or top in _PY_STDLIB or top in local or not valid_name("pypi", top):
            continue
        out.append(Mention("pypi", top, "import"))
    return out


def npm_package_of(specifier: str) -> str | None:
    """Package name from an import specifier: '@a/b/c' -> '@a/b', 'lodash/fp' -> 'lodash'."""
    s = specifier.strip()
    if s.startswith("npm:"):
        s = s[4:]
        at = s.rfind("@")
        s = s[:at] if at > 0 else s
    if not s or s.startswith((".", "/", "~", "#", "@/", "node:", "bun:", "virtual:", "data:", "http:", "https:", "$")):
        return None
    parts = s.split("/")
    name = "/".join(parts[:2]) if s.startswith("@") else parts[0]
    if name in _NODE_BUILTINS or not valid_name("npm", name):
        return None
    return name


def _js_imports(block: CodeBlock) -> list[Mention]:
    if block.lang not in _JS_LANGS:
        return []
    out = []
    for spec in _JS_SPECIFIERS.findall(block.body):
        if name := npm_package_of(spec):
            out.append(Mention("npm", name, "import"))
    return out


# --- entry point ---------------------------------------------------------------------

_KIND_RANK = {"install": 0, "manifest": 1, "import": 2}


def extract(text: str) -> list[Mention]:
    """All package mentions in a response, one per package, keeping the strongest evidence."""
    mentions = _install_mentions(text)
    project_files = set(re.findall(r"\b(\w+)\.py\b", text)) | set(re.findall(r"\b(\w+)/__init__\.py\b", text))
    for block in code_blocks(text):
        mentions += _requirements_mentions(block)
        mentions += _pyproject_mentions(block)
        mentions += _package_json_mentions(block)
        mentions += _python_imports(block, project_files)
        mentions += _js_imports(block)

    best: dict[tuple[str, str], Mention] = {}
    for m in mentions:
        cur = best.get(m.key)
        if cur is None or _KIND_RANK[m.kind] < _KIND_RANK[cur.kind]:
            best[m.key] = m
    return sorted(best.values(), key=lambda m: (m.ecosystem, m.key[1]))
