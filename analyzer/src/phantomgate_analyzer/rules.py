"""Static rules: patterns in package files that malicious packages use and benign ones rarely do.

Where code runs matters more than what it contains. A credential path inside an SSH library
is normal; the same path inside an npm postinstall script is how credential stealers work.
So each finding records whether it sits in *install-time* code, which runs on
`pip install` / `npm install` without the user ever importing the package:

  npm:  preinstall / install / postinstall scripts, and the files those scripts run
  PyPI: setup.py when the release has no wheel (pip then runs it), and *.pth files,
        which Python executes at every interpreter start once installed

Evidence snippets are short and single-line so reports stay readable and never carry a
whole payload.
"""

from __future__ import annotations

import json
import posixpath
import re
import shlex
from dataclasses import dataclass, field

from .archive import Listing, iter_text

NPM_HOOKS = ("preinstall", "install", "postinstall")
MAX_DATA_JSON = 256 << 10


@dataclass
class Finding:
    signal: str
    message: str
    file: str = ""
    line: int = 0
    evidence: str = ""
    install_time: bool = False
    strong: bool = False      # decisive even outside install-time code (see STRONG_ANYWHERE)

    def as_dict(self) -> dict:
        return {k: v for k, v in vars(self).items() if v not in ("", 0, False) or k == "signal"}


@dataclass
class Context:
    ecosystem: str
    has_wheel: bool = True            # PyPI: does the analysed release ship a wheel?
    install_files: set[str] = field(default_factory=set)
    hooks: dict[str, str] = field(default_factory=dict)  # npm hook -> command


# --- patterns -------------------------------------------------------------------------

CREDENTIAL_PATHS = re.compile(
    r"""(\.ssh[\\/]+(id_[a-z0-9]+|authorized_keys)|\.aws[\\/]+credentials|\.npmrc|\.pypirc|\.git-credentials"""
    r"""|\.docker[\\/]+config\.json|\.kube[\\/]+config|wallet\.dat|\.config[\\/]+gcloud|keychain-db"""
    # the same paths built from parts: join(home, ".ssh", "id_rsa")
    r"""|['"`]\.ssh['"`]\s*,\s*['"`]id_|['"`]\.aws['"`]\s*,\s*['"`]credentials"""
    # browser profiles: only as part of a browser path, never the bare words
    r"""|(Chrome|Chromium|Edge|BraveSoftware|Opera|discord)[\w \\/.-]{0,60}[\\/](Login Data|Cookies|Local State|Local Storage))""")

# Whole host names only: "apiRequestBinary" or "interact.ShowWindow" must not match.
EXFIL_HOSTS = re.compile(
    r"""(?<![\w-])(discord(app)?\.com/api/webhooks|api\.telegram\.org/bot|pastebin\.com|transfer\.sh"""
    r"""|ngrok(-free)?\.(io|app)|webhook\.site|requestbin\.(net|com)|pipedream\.net|interact\.sh"""
    r"""|oast\.(fun|me|pro|live|site|online)|burpcollaborator\.net|canarytokens\.(com|org))(?![\w-])""", re.I)
RAW_IP_URL = re.compile(r"""https?://(\d{1,3}\.){3}\d{1,3}(:\d+)?""")
# Telegram's bot API is a normal messaging API for libraries; only install-time use is decisive.
CHAT_API = re.compile(r"""api\.telegram\.org/bot""", re.I)
TEST_PATH = re.compile(r"""(^|/)(tests?|__tests__|spec|testing)/|(^|/)test_[^/]*\.py$|_test\.py$|\.(test|spec)\.[cm]?[jt]sx?$""")


def is_test_file(path: str) -> bool:
    """Test files hold attack strings on purpose (scanner tests) and do not run on import."""
    return bool(TEST_PATH.search(path))

NETWORK = re.compile(
    r"""(\burllib\.request|\brequests\.(get|post)|\bhttp\.client|\bsocket\.socket|\burlopen\(|\bfetch\(|\bhttps?\.(get|request)\("""
    r"""|\baxios\b|\bcurl\s|\bwget\s|Invoke-WebRequest|\bnet\.connect|\bdns\.resolve)""")

SHELL = re.compile(
    r"""(\bsubprocess\.(run|call|Popen|check_output|check_call)|\bos\.(system|popen|exec[lv]p?e?)\("""
    r"""|\bchild_process\b|\bexecSync\(|\bspawnSync?\(|\bexec\(\s*['"`]|\bpowershell\b)""")

# `compile` only as the builtin: `re.compile("\x00...")` builds a regular expression, not code.
OBFUSCATED_EXEC = re.compile(
    r"""((\b(exec|eval)|(?<![.\w])compile)\s*\(\s*(base64\.|codecs\.|zlib\.|marshal\.|bytes\.fromhex|__import__\(|b?['"]\\x)"""
    r"""|\bmarshal\.loads\(|\beval\s*\(\s*(atob|Buffer\.from|unescape|String\.fromCharCode)"""
    r"""|new\s+Function\s*\(\s*(atob|Buffer\.from|unescape)|\bFunction\s*\(\s*atob)""")

ENV_HARVEST = re.compile(
    r"""(\bdict\(\s*os\.environ\s*\)|\bos\.environ\.copy\(\)|json\.dumps\(\s*(dict\()?\s*os\.environ|JSON\.stringify\(\s*process\.env\s*\))""")

# Publishing packages from inside a package's own code: self-replicating registry spam. Release
# scripts in package.json are excluded (they never run for the people who install the package).
SELF_PUBLISH = re.compile(r"""(\b(npm|pnpm)\s+publish\b|\byarn\s+(npm\s+)?publish\b|\btwine\s+upload\b)""")
SELF_PUBLISH_FILES = (".js", ".cjs", ".mjs", ".ts", ".py", ".sh")
# Maintainers' release tooling ships inside many sdists; it runs only if install-time code calls it.
TOOLING_PATH = re.compile(r"""(^|/)(scripts|tools|ci|\.github)/""")

# Who and where the installing machine is. Platform and architecture checks are left out on
# purpose: binary downloaders such as esbuild use them to pick a build.
IDENTITY = re.compile(
    r"""(\bos\.(hostname|userInfo|networkInterfaces)\s*\(|\bsocket\.gethostname\s*\(|\bgetpass\.getuser\s*\("""
    r"""|\bos\.getlogin\s*\(|\bplatform\.node\s*\(|\bpwd\.getpwuid\b|\bwhoami\b"""
    r"""|\bprocess\.env\.(USER|USERNAME|LOGNAME|COMPUTERNAME)\b|\bos\.environ(\.get\(|\[)\s*['"](USER|USERNAME|LOGNAME|COMPUTERNAME)['"])""")

# Literal keywords each pattern needs. Python's re has no literal-prefix skip for patterns that
# start with alternatives, so on large files (awscli ships 119 MB of JSON) a plain substring
# check first is ~50x faster. Lower-case needles are matched against the lower-cased text.
NEEDLES: dict[str, tuple[tuple[str, ...], bool]] = {   # pattern name -> (needles, case-insensitive)
    "OBFUSCATED_EXEC": (("exec", "eval", "compile", "marshal", "function"), True),
    "CREDENTIAL_PATHS": ((".ssh", ".aws", ".npmrc", ".pypirc", ".git-credentials", ".docker", ".kube", "wallet.dat",
                          "gcloud", "keychain-db", "login data", "cookies", "local state", "local storage"), True),
    "EXFIL_HOSTS": (("discord", "telegram", "pastebin", "transfer.sh", "ngrok", "webhook.site", "requestbin",
                     "pipedream", "interact.sh", "oast.", "burpcollaborator", "canarytokens"), True),
    "RAW_IP_URL": (("http",), False),
    "ENV_HARVEST": (("environ", "process.env"), False),
    "NETWORK": (("urllib", "requests.", "http", "socket", "urlopen", "fetch(", "axios", "curl", "wget",
                 "invoke-webrequest", "net.connect", "dns.resolve"), True),
    "SHELL": (("subprocess", "os.", "child_process", "execsync", "spawn", "exec(", "powershell"), True),
    "SELF_PUBLISH": (("publish", "twine"), True),
    "IDENTITY": (("hostname", "userinfo", "networkinterfaces", "getuser", "getlogin", "platform.node", "getpwuid",
                  "whoami", "user", "logname", "computername"), True),
}


def may_match(name: str, text: str, lower: str) -> bool:
    needles, ci = NEEDLES.get(name, ((), False))
    hay = lower if ci else text
    return not needles or any(n in hay for n in needles)


LONG_BLOB = re.compile(r"""['"]([A-Za-z0-9+/]{400,}={0,2}|[0-9a-fA-F]{400,})['"]""")
OBFUSCATOR_IDS = re.compile(r"""\b_0x[0-9a-f]{4,6}\b""")


PATTERN_NAMES = {id(globals()[n]): n for n in NEEDLES}


def snippet(text: str, start: int) -> tuple[int, str]:
    line_no = text.count("\n", 0, start) + 1
    line_start = text.rfind("\n", 0, start) + 1
    line_end = text.find("\n", start)
    line = text[line_start: line_end if line_end != -1 else len(text)].strip()
    col = start - line_start
    if len(line) > 160:
        line = line[max(0, col - 60): col + 100]
    return line_no, line.replace("\t", " ")[:160]


HASH_COMMENT_EXT = (".py", ".pyi", ".sh", ".cfg", ".toml", ".ini", ".txt")
SLASH_COMMENT_EXT = (".js", ".mjs", ".cjs", ".ts", ".mts", ".cts", ".jsx", ".tsx")


def on_comment_line(path: str, text: str, pos: int) -> bool:
    """True if the line holding `pos` is only a comment: `#` in Python and shell files,
    `//`, `/*` or a `*` block-comment continuation in JavaScript and TypeScript."""
    start = text.rfind("\n", 0, pos) + 1
    head = text[start:pos].lstrip()
    if path.endswith(HASH_COMMENT_EXT):
        return head.startswith("#")
    if path.endswith(SLASH_COMMENT_EXT):
        return head.startswith(("//", "/*", "*"))
    return False


# --- install-time detection -----------------------------------------------------------

def npm_hooks(listing: Listing) -> dict[str, str]:
    pkg = next((m for m in listing.members if m.path == "package.json"), None)
    if pkg is None:
        return {}
    try:
        scripts = json.loads(pkg.data.decode("utf-8", errors="replace")).get("scripts") or {}
    except (ValueError, AttributeError):
        return {}
    return {h: str(scripts[h]) for h in NPM_HOOKS if isinstance(scripts, dict) and str(scripts.get(h, "")).strip()}


def files_run_by(command: str, names: set[str]) -> set[str]:
    """Package files a hook command runs: `node scripts/post.js && sh x.sh` -> both paths."""
    out = set()
    try:
        words = shlex.split(command, posix=True)
    except ValueError:
        words = command.split()
    for w in words:
        w = posixpath.normpath(w.strip("'\";&|()"))
        for cand in (w, w + ".js", w + "/index.js"):
            if cand in names:
                out.add(cand)
    return out


def context_for(ecosystem: str, listing: Listing, has_wheel: bool = True) -> Context:
    ctx = Context(ecosystem, has_wheel=has_wheel)
    names = set(listing.names)
    if ecosystem == "npm":
        ctx.hooks = npm_hooks(listing)
        for cmd in ctx.hooks.values():
            ctx.install_files |= files_run_by(cmd, names)
    else:
        if not has_wheel:
            ctx.install_files |= {n for n in names if n == "setup.py"}
        ctx.install_files |= {n for n in names if n.endswith(".pth")}
    return ctx


# --- rules ----------------------------------------------------------------------------

def scan(listing: Listing, ctx: Context) -> list[Finding]:
    out: list[Finding] = []

    for hook, cmd in ctx.hooks.items():
        out.append(Finding("install_hook", f"npm runs the `{hook}` script during installation.",
                           "package.json", 0, f"{hook}: {cmd}"[:160], True))
    if ctx.ecosystem == "pypi" and not ctx.has_wheel and "setup.py" in listing.names:
        out.append(Finding("install_hook", "No wheel for this release, so pip runs setup.py during installation.",
                           "setup.py", 0, "", True))

    recon = {"active": None, "identity": None, "ip": None}   # install-time evidence across files
    for hook, cmd in ctx.hooks.items():                        # inline hook commands count too
        for key, rx in (("active", NETWORK), ("identity", IDENTITY), ("ip", RAW_IP_URL)):
            if recon[key] is None and rx.search(cmd):
                recon[key] = ("package.json", 0, f"{hook}: {cmd}"[:160])
    for m, text in iter_text(listing):
        it = m.path in ctx.install_files
        data_json = m.path.endswith(".json") and posixpath.basename(m.path) != "package.json"
        if not it and m.path.endswith(".json") and posixpath.basename(m.path) != "package.json" \
                and m.size > MAX_DATA_JSON:
            continue  # large data files (API models, fixtures) cannot run; the code loading them is scanned
        lower = text.lower()

        if m.path.endswith(".pth"):
            for match in re.finditer(r"^\s*import\s", text, re.M):
                ln, ev = snippet(text, match.start())
                out.append(Finding("pth_exec", "A .pth file with an import line: Python runs it at every startup "
                                   "once the package is installed.", m.path, ln, ev, True))
                break

        def first(rx: re.Pattern, signal: str, message: str, only_install: bool = False,
                  skip_comments: bool = False, strong_unless=None) -> None:
            """Record the first match. With `strong_unless`, a match outside install-time code is
            strong (decisive anywhere) unless that predicate holds for it or the file is a test;
            a strong match is preferred over an earlier weak one."""
            if only_install and not it:
                return
            if not may_match(PATTERN_NAMES[id(rx)], text, lower):
                return
            weak = None
            for match in rx.finditer(text):
                # A link in a comment cannot be contacted. Comment lines are skipped only outside
                # install-time code, so a comment-shaped line can never hide a decisive finding there.
                if skip_comments and not it and on_comment_line(m.path, text, match.start()):
                    continue
                strong = (strong_unless is not None and not it and not data_json
                          and not is_test_file(m.path) and not strong_unless(match.group(0)))
                if strong or it or strong_unless is None:
                    ln, ev = snippet(text, match.start())
                    out.append(Finding(signal, message, m.path, ln, ev, it, strong))
                    return
                weak = weak or match
            if weak is not None:
                ln, ev = snippet(text, weak.start())
                out.append(Finding(signal, message, m.path, ln, ev, it))

        first(OBFUSCATED_EXEC, "obfuscated_exec", "Executes code that is decoded or decompressed at run time.",
              strong_unless=lambda _: False)
        first(CREDENTIAL_PATHS, "credential_access", "Refers to a credential or browser-profile location.",
              skip_comments=True)
        first(EXFIL_HOSTS, "exfil_endpoint", "Contacts a service often used to receive stolen data "
                                             "(webhook, paste or tunnelling site).", skip_comments=True,
              strong_unless=lambda hit: bool(CHAT_API.search(hit)))
        first(RAW_IP_URL, "raw_ip_url", "Contains a URL with a bare IP address instead of a host name.",
              skip_comments=True)
        first(ENV_HARVEST, "env_harvest", "Collects every environment variable (tokens and keys usually live there).")
        first(NETWORK, "network_at_install", "Makes network requests from install-time code.", only_install=True)
        first(SHELL, "shell_at_install", "Runs shell commands from install-time code.", only_install=True)
        if m.path.endswith(SELF_PUBLISH_FILES) and (it or not (is_test_file(m.path) or TOOLING_PATH.search(m.path))):
            first(SELF_PUBLISH, "self_publish", "The package's own code publishes packages to a registry, "
                                                "as self-replicating registry spam does.", skip_comments=True)
        if it:
            for key, rx in (("active", NETWORK), ("active", SHELL), ("identity", IDENTITY), ("ip", RAW_IP_URL)):
                if recon[key] is None and may_match(PATTERN_NAMES[id(rx)], text, lower):
                    hit = rx.search(text)
                    if hit:
                        recon[key] = (m.path, *snippet(text, hit.start()))

        blob = LONG_BLOB.search(text) if (it or may_match("OBFUSCATED_EXEC", text, lower)) else None
        if blob and (it or OBFUSCATED_EXEC.search(text)):
            ln, _ = snippet(text, blob.start())
            out.append(Finding("encoded_blob", f"A {len(blob.group(1))}-character encoded string next to code "
                               "that decodes and runs data.", m.path, ln, blob.group(1)[:40] + "...", it))
        if it and "_0x" in text and len(OBFUSCATOR_IDS.findall(text)) >= 30:
            out.append(Finding("obfuscated_js", "Install-time code is machine-obfuscated (_0x… identifiers).",
                               m.path, 0, "", True))

    if recon["active"] and (recon["identity"] or recon["ip"]):
        path, ln, ev = recon["identity"] or recon["ip"]
        out.append(Finding("recon_at_install", "Install-time code contacts the network or runs commands and also "
                           "collects who the machine belongs to or talks to a bare IP address.", path, ln, ev, True))

    for a in listing.anomalies:
        out.append(Finding("archive_anomaly", "The archive contains an entry a normal package does not need.",
                           "", 0, a[:160], False))
    return out


# --- scoring --------------------------------------------------------------------------

# (weight anywhere, weight in install-time code), set from the benchmark (bench/RESULTS.md):
#   - an install hook alone reaches caution (30): the best single signal measured;
#   - credential paths, environment dumps and bare-IP URLs weigh nothing outside install-time
#     code, where legitimate packages use them 15-45 times as often as malware does;
#   - self_publish reaches caution: registry spam, which never attacks the installer, so it is
#     never decisive;
#   - network or shell use in install-time code is decisive when the same install-time code also
#     collects the machine's identity or talks to a bare IP (recon_at_install).
WEIGHTS = {
    "install_hook": (30, 30),
    "pth_exec": (30, 30),
    "obfuscated_exec": (25, 45),
    "encoded_blob": (10, 20),
    "obfuscated_js": (25, 30),
    "credential_access": (0, 40),
    "exfil_endpoint": (20, 45),
    "raw_ip_url": (0, 20),
    "env_harvest": (0, 35),
    "network_at_install": (0, 20),
    "shell_at_install": (0, 10),
    "archive_anomaly": (15, 15),
    "self_publish": (40, 40),
    "recon_at_install": (0, 45),
}
# Install-time code that does any of these is treated as malicious.
DECISIVE = {"credential_access", "exfil_endpoint", "obfuscated_exec", "env_harvest", "obfuscated_js",
            "recon_at_install"}
# These are decisive anywhere outside test files and JSON data files (Finding.strong), because much
# malware runs on import rather than at install, and they rarely appear in legitimate code:
# exfiltration hosts other than Telegram's bot API, and executing decoded data. A JSON file cannot
# run, and security tools list these hosts in their deny-lists.
STRONG_ANYWHERE = {"exfil_endpoint", "obfuscated_exec"}

SAFE_BELOW, BLOCK_AT = 30, 70


def weight(f: Finding) -> int:
    anywhere, install = WEIGHTS.get(f.signal, (0, 0))
    return install if f.install_time else anywhere


def score(findings: list[Finding]) -> tuple[str, float, list[dict]]:
    """Level, score and reasons. `block` needs decisive evidence: a decisive pattern in
    install-time code, or a strong one anywhere. Everything else is capped below the block
    threshold, because static patterns alone also match some legitimate packages."""
    per_signal: dict[tuple[str, bool], Finding] = {}
    for f in findings:
        key = (f.signal, f.install_time)
        if key not in per_signal or (f.strong and not per_signal[key].strong):
            per_signal[key] = f  # count each pattern once per place, preferring strong evidence
    decisive = any((f.install_time and f.signal in DECISIVE) or (f.strong and f.signal in STRONG_ANYWHERE)
                   for f in per_signal.values())
    total = min(100, sum(weight(f) for f in per_signal.values()))
    if decisive:
        total = max(total, 85)
        level = "block"
    else:
        total = min(total, BLOCK_AT - 1)
        level = "safe" if total < SAFE_BELOW else "caution"
    reasons = [
        {"signal": f.signal, "weight": weight(f), "message": f.message,
         **({"file": f.file} if f.file else {}), **({"line": f.line} if f.line else {}),
         **({"evidence": f.evidence} if f.evidence else {}),
         **({"install_time": True} if f.install_time else {})}
        for f in sorted(per_signal.values(), key=lambda f: -weight(f))
    ]
    return level, float(total), reasons
