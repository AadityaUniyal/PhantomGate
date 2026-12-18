// Package-name rules shared by the search box and the package report page.

export const ECOSYSTEMS = ["pypi", "npm"] as const;
export type Ecosystem = (typeof ECOSYSTEMS)[number];

export const ECOSYSTEM_LABEL: Record<Ecosystem, string> = { pypi: "PyPI", npm: "npm" };

export function isEcosystem(s: string): s is Ecosystem {
  return (ECOSYSTEMS as readonly string[]).includes(s);
}

// PEP 508 project names, and npm names (optionally scoped). Same limits as the CLI.
const PYPI_NAME = /^([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9._-]*[A-Za-z0-9])$/;
const NPM_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;

export function isValidName(eco: Ecosystem, name: string): boolean {
  if (name.length === 0 || name.length > 214) return false;
  return eco === "pypi" ? PYPI_NAME.test(name) : NPM_NAME.test(name.toLowerCase());
}

/** PEP 503 for PyPI (lowercase, runs of - _ . become -); lowercase for npm. */
export function normalize(eco: Ecosystem, name: string): string {
  const lower = name.trim().toLowerCase();
  return eco === "pypi" ? lower.replace(/[-_.]+/g, "-") : lower;
}

export type ParsedRef = { ecosystem: Ecosystem; name: string } | { error: string };

/** Parses "pypi:requests", "npm:@types/node" or "npm @types/node". A version suffix is ignored. */
export function parseRef(input: string): ParsedRef {
  const m = input.trim().match(/^(pypi|npm)\s*[:\s]\s*(.+)$/i);
  if (!m) return { error: "Start with pypi: or npm:, for example pypi:requests" };
  const ecosystem = m[1].toLowerCase() as Ecosystem;
  let name = m[2].trim();
  // Drop a version: "requests==2.0", "chalk@5", "@types/node@20".
  name = ecosystem === "npm" ? name.replace(/(?<=.)@.*$/, "") : name.split(/[=<>!~;\[ ]/)[0];
  if (!isValidName(ecosystem, name)) {
    return { error: `“${name}” is not a valid ${ECOSYSTEM_LABEL[ecosystem]} package name` };
  }
  return { ecosystem, name };
}

export function packagePath(eco: Ecosystem, name: string): string {
  return `/p/${eco}/${name.split("/").map(encodeURIComponent).join("/")}`;
}

export function registryUrl(eco: Ecosystem, name: string): string {
  return eco === "pypi" ? `https://pypi.org/project/${name}/` : `https://www.npmjs.com/package/${name}`;
}
