// Turns whatever a user pastes into a list of package references: a requirements.txt, a
// package.json, install commands copied from an AI answer, or pypi:/npm: names. Anything that is
// not a registry package (paths, URLs, Git, options) is reported as skipped, never dropped silently.

import { ECOSYSTEM_LABEL, isValidName, normalize, type Ecosystem } from "./names.ts";

export type Ref = { ecosystem: Ecosystem; name: string; line: number };
export type Skipped = { line: number; text: string; reason: string };
export type Parsed = { format: "package.json" | "text"; packages: Ref[]; skipped: Skipped[]; truncated: number };

/** The most packages one check sends to the server. */
export const MAX_PACKAGES = 50;

const NPM_DEP_KEYS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];

const PIP_CMD = /^(?:sudo\s+)?(?:python3?\s+-m\s+)?(?:pip3?|uv\s+pip|uv|poetry|pipx)\s+(?:install|add)\b(.*)$/i;
const NPM_CMD = /^(?:sudo\s+)?(?:npm|pnpm|yarn|bun)\s+(?:install|i|add)\b(.*)$/i;
const NON_REGISTRY = /:\/\/|^git\+|^(?:file|link|workspace|portal|github|gitlab|bitbucket):|^[./~]|^[A-Za-z]:\\/;

export function parseInput(text: string, fallback: Ecosystem): Parsed {
  const trimmed = text.trim();
  const parsed = trimmed.startsWith("{") ? parsePackageJson(text) : parseText(text, fallback);
  return finish(parsed);
}

function parsePackageJson(text: string): Omit<Parsed, "truncated"> {
  const skipped: Skipped[] = [];
  const packages: Ref[] = [];
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return { format: "package.json", packages, skipped: [{ line: 1, text: "", reason: "Not valid JSON" }] };
  }
  const lines = text.split(/\r?\n/);
  const lineOf = (name: string) => {
    const i = lines.findIndex((l) => l.includes(`"${name}"`));
    return i < 0 ? 1 : i + 1;
  };
  const obj = (doc && typeof doc === "object" ? doc : {}) as Record<string, unknown>;
  for (const key of NPM_DEP_KEYS) {
    const deps = obj[key];
    if (!deps || typeof deps !== "object") continue;
    for (const [name, spec] of Object.entries(deps as Record<string, unknown>)) {
      const line = lineOf(name);
      const s = typeof spec === "string" ? spec.trim() : "";
      if (s.startsWith("npm:")) {
        // An alias installs a different package: check the real one.
        add(packages, skipped, "npm", stripNpmVersion(s.slice(4)), line, `${name}: ${s}`);
      } else if (NON_REGISTRY.test(s) || /^[\w.-]+\/[\w.-]+(#.*)?$/.test(s)) {
        skipped.push({ line, text: `${name}: ${s}`, reason: "Not from the registry (path, URL, Git or workspace)" });
      } else {
        add(packages, skipped, "npm", name, line, name);
      }
    }
  }
  return { format: "package.json", packages, skipped };
}

function parseText(text: string, fallback: Ecosystem): Omit<Parsed, "truncated"> {
  const packages: Ref[] = [];
  const skipped: Skipped[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const content = raw.replace(/(^|\s)#.*$/, "").trim();
    if (!content) return;

    const pip = content.match(PIP_CMD);
    const npm = content.match(NPM_CMD);
    if (pip || npm) {
      const eco: Ecosystem = pip ? "pypi" : "npm";
      for (const tok of ((pip ?? npm)![1] ?? "").trim().split(/\s+/).filter(Boolean)) {
        if (tok.startsWith("-")) continue; // flags such as -g, --save-dev, -U
        token(packages, skipped, eco, tok, line);
      }
      return;
    }

    if (content.startsWith("-")) {
      skipped.push({ line, text: content, reason: "pip option, not a package" });
      return;
    }

    // One or more explicit references on a line: "pypi:requests npm:chalk".
    if (/^(pypi|npm)\s*:/i.test(content)) {
      for (const tok of content.split(/[\s,]+/).filter(Boolean)) {
        const m = tok.match(/^(pypi|npm):(.+)$/i);
        if (m) token(packages, skipped, m[1].toLowerCase() as Ecosystem, m[2], line);
        else skipped.push({ line, text: tok, reason: "Start each name with pypi: or npm:" });
      }
      return;
    }

    // A requirement line such as "requests[socks]>=2.31 ; python_version > '3.8'".
    token(packages, skipped, fallback, content, line);
  });
  return { format: "text", packages, skipped };
}

function token(packages: Ref[], skipped: Skipped[], eco: Ecosystem, tok: string, line: number) {
  const t = tok.trim();
  if (NON_REGISTRY.test(t) || /\s@\s/.test(t)) {
    skipped.push({ line, text: t, reason: "Not from the registry (path, URL or Git)" });
    return;
  }
  const name = eco === "npm" ? stripNpmVersion(t) : t.split(/[=<>!~;\[\s@(]/)[0];
  add(packages, skipped, eco, name, line, t);
}

function stripNpmVersion(spec: string): string {
  return spec.replace(/(?<=.)@.*$/, "");
}

function add(packages: Ref[], skipped: Skipped[], eco: Ecosystem, name: string, line: number, text: string) {
  if (!isValidName(eco, name)) {
    skipped.push({ line, text, reason: `Not a valid ${ECOSYSTEM_LABEL[eco]} package name` });
    return;
  }
  packages.push({ ecosystem: eco, name, line });
}

function finish(p: Omit<Parsed, "truncated">): Parsed {
  const seen = new Set<string>();
  const unique = p.packages.filter((r) => {
    const key = `${r.ecosystem}:${normalize(r.ecosystem, r.name)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return {
    ...p,
    packages: unique.slice(0, MAX_PACKAGES),
    truncated: Math.max(0, unique.length - MAX_PACKAGES),
  };
}
