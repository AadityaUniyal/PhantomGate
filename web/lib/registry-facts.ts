import type { Ecosystem } from "./names.ts";

// Public registry facts for a package page that has no PhantomGate verdict. These are the same
// kinds of metadata the CLI scores (age, release history, install-time code, popularity), shown
// as facts, not as a verdict. Small endpoints only: npm's full document can be megabytes.

export type RegistryFacts = {
  latestVersion?: string;
  description?: string;
  license?: string;
  repositoryUrl?: string;
  homepage?: string;
  firstPublished?: string; // ISO
  latestPublished?: string; // ISO
  releases?: number;
  weeklyDownloads?: number;
  /** true: the latest release runs code at install time; false: it does not; undefined: unknown. */
  installTimeCode?: boolean;
  installTimeNote?: string;
};

const UA = { "User-Agent": "phantomgate-web (+https://github.com/AadityaUniyal/PhantomGate)" };

async function getJson(url: string): Promise<unknown | undefined> {
  try {
    const res = await fetch(url, { headers: UA, next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000) });
    return res.ok ? await res.json() : undefined;
  } catch {
    return undefined;
  }
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

function npmPath(name: string) {
  return name.startsWith("@") ? "@" + encodeURIComponent(name.slice(1)) : encodeURIComponent(name);
}

function cleanRepo(url?: string) {
  if (!url) return undefined;
  const u = url.replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/\.git$/, "");
  return /^https?:\/\//.test(u) ? u : undefined;
}

// Registry JSON is untyped; every field is checked before use.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function npmFacts(name: string): Promise<RegistryFacts | undefined> {
  const [latest, downloads] = (await Promise.all([
    getJson(`https://registry.npmjs.org/${npmPath(name)}/latest`),
    getJson(`https://api.npmjs.org/downloads/point/last-week/${npmPath(name)}`),
  ])) as [Any, Any];
  if (!latest) return undefined;
  const scripts = latest.scripts ?? {};
  const hooks = ["preinstall", "install", "postinstall"].filter((k) => typeof scripts[k] === "string");
  const repo = typeof latest.repository === "string" ? latest.repository : latest.repository?.url;
  return {
    latestVersion: str(latest.version),
    description: str(latest.description),
    license: str(typeof latest.license === "string" ? latest.license : latest.license?.type),
    repositoryUrl: cleanRepo(str(repo)),
    homepage: str(latest.homepage),
    weeklyDownloads: typeof downloads?.downloads === "number" ? downloads.downloads : undefined,
    installTimeCode: hooks.length > 0,
    installTimeNote: hooks.length ? `Runs ${hooks.join(", ")} scripts` : "No install scripts",
  };
}

async function pypiFacts(name: string): Promise<RegistryFacts | undefined> {
  const doc = (await getJson(`https://pypi.org/pypi/${encodeURIComponent(name)}/json`)) as Any;
  if (!doc?.info) return undefined;
  const info = doc.info;
  const uploads: string[] = Object.values(doc.releases ?? {})
    .flatMap((files: Any) => (Array.isArray(files) ? files : []))
    .map((f: Any) => f?.upload_time_iso_8601)
    .filter(Boolean)
    .sort();
  const latestFiles: Any[] = Array.isArray(doc.urls) ? doc.urls : [];
  const hasWheel = latestFiles.some((f) => f?.packagetype === "bdist_wheel");
  const urls: Record<string, string> = info.project_urls ?? {};
  const repo = Object.entries(urls).find(([k]) => /^(source|source code|repository|code|github)$/i.test(k))?.[1];
  const latestUploads = latestFiles.map((f) => f?.upload_time_iso_8601).filter(Boolean).sort();
  return {
    latestVersion: str(info.version),
    description: str(info.summary),
    // Some projects paste the whole licence text into this field; show it only when it is a name.
    license: str(info.license_expression) ?? ((str(info.license)?.length ?? 99) <= 40 ? str(info.license) : undefined),
    repositoryUrl: cleanRepo(str(repo)),
    homepage: str(info.home_page) ?? str(urls.Homepage),
    firstPublished: uploads[0],
    latestPublished: latestUploads[0],
    releases: Object.values(doc.releases ?? {}).filter((files: Any) => Array.isArray(files) && files.length).length,
    installTimeCode: latestFiles.length ? !hasWheel : undefined,
    installTimeNote: latestFiles.length
      ? hasWheel
        ? "Ships a wheel, so pip installs it without running its build code"
        : "No wheel: pip builds it from source, which runs its setup code"
      : undefined,
  };
}

/** Facts from the public registry, or undefined if it could not be read. */
export function registryFacts(eco: Ecosystem, name: string): Promise<RegistryFacts | undefined> {
  return eco === "npm" ? npmFacts(name) : pypiFacts(name);
}
