import "server-only";
import { SUPABASE_KEY, SUPABASE_URL } from "./config";
import type { Ecosystem } from "./names";
import type { Alert, AnalysedPackage, Level, PackageReport, Phantom, PublicStats } from "./types";

// Reads go through Supabase's REST API with the publishable key, so the site sees exactly
// what row-level security lets any visitor see. Responses are cached for a short time.

class DataError extends Error {}

async function rest<T>(path: string, init: { revalidate: number; method?: string; body?: string }): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    body: init.body,
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    next: { revalidate: init.revalidate },
  });
  if (!res.ok) throw new DataError(`Supabase ${res.status} for ${path.split("?")[0]}`);
  return (await res.json()) as T;
}

export async function getStats(): Promise<PublicStats | null> {
  try {
    return await rest<PublicStats>("rpc/public_stats", { method: "POST", body: "{}", revalidate: 60 });
  } catch {
    return null;
  }
}

const ALERT_SELECT = "id,severity,kind,title,details,created_at,package:packages(ecosystem,name)";

export async function getAlerts(limit = 50): Promise<Alert[] | null> {
  try {
    return await rest<Alert[]>(`alerts?select=${ALERT_SELECT}&order=created_at.desc&limit=${limit}`, { revalidate: 30 });
  } catch {
    return null;
  }
}

/** Every package with a current verdict. Packages are public rows; phantom names are not among them unless registered. */
export async function getAnalysedPackages(): Promise<AnalysedPackage[] | null> {
  const select =
    "ecosystem,name,latest_version," +
    "verdict:verdicts!packages_current_verdict_fk(level,score,reasons,created_at)," +
    "versions:package_versions(version,has_install_hooks)";
  try {
    return await rest<AnalysedPackage[]>(`packages?select=${select}&current_verdict_id=not.is.null&order=name.asc&limit=1000`, {
      revalidate: 60,
    });
  } catch {
    return null;
  }
}

export async function getRegisteredPhantoms(): Promise<Phantom[] | null> {
  // Row-level security returns only names that have been registered on a registry.
  const select = "ecosystem,name,status,occurrences,distinct_models,distinct_prompts,first_harvested_at,registered_detected_at";
  try {
    return await rest<Phantom[]>(`phantom_names?select=${select}&order=registered_detected_at.desc`, { revalidate: 60 });
  } catch {
    return null;
  }
}

export async function getPackage(eco: Ecosystem, normalized: string): Promise<PackageReport | null | undefined> {
  const q = `ecosystem=eq.${eco}&normalized_name=eq.${encodeURIComponent(normalized)}`;
  try {
    const rows = await rest<PackageReport[]>(
      `packages?${q}&select=*,` +
        "verdict:verdicts!packages_current_verdict_fk(level,score,reasons,engine_version,created_at)," +
        "signals:signals!signals_package_id_fkey(kind,weight,evidence,engine_version,detected_at)," +
        "versions:package_versions(version,published_at,has_install_hooks,artifact_sha256)," +
        "history:verdicts!verdicts_package_id_fkey(level,score,engine_version,created_at)," +
        "phantom:phantom_names(occurrences,distinct_models,distinct_prompts,first_harvested_at,registered_detected_at)",
      { revalidate: 60 },
    );
    return rows[0] ?? null;
  } catch {
    return undefined; // the service could not be reached: say so, don't claim "unknown package"
  }
}

export type RegistryLookup = { exists: boolean } | { error: true };

/** Whether the name exists on its public registry right now. Existence only, no verdict. */
export async function registryExists(eco: Ecosystem, name: string): Promise<RegistryLookup> {
  const url =
    eco === "pypi"
      ? `https://pypi.org/simple/${encodeURIComponent(name)}/`
      : `https://registry.npmjs.org/${name.startsWith("@") ? "@" + encodeURIComponent(name.slice(1)) : encodeURIComponent(name)}`;
  try {
    const res = await fetch(url, {
      method: "HEAD",
      headers: { "User-Agent": "phantomgate-web (+https://github.com/AadityaUniyal/PhantomGate)" },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) return { exists: false };
    if (res.ok) return { exists: true };
    return { error: true };
  } catch {
    return { error: true };
  }
}

export type StoredVerdict = { ecosystem: Ecosystem; normalized_name: string; verdict: { level: Level; score: number } | null };

/** Current verdicts for a batch of packages, in one request. Undefined if the service is down. */
export async function getVerdicts(refs: { ecosystem: Ecosystem; normalized: string }[]): Promise<StoredVerdict[] | undefined> {
  if (refs.length === 0) return [];
  const groups = (["pypi", "npm"] as const)
    .map((eco) => {
      const names = refs.filter((r) => r.ecosystem === eco).map((r) => `"${r.normalized.replace(/"/g, "")}"`);
      return names.length ? `and(ecosystem.eq.${eco},normalized_name.in.(${names.join(",")}))` : null;
    })
    .filter(Boolean);
  const select = "ecosystem,normalized_name,verdict:verdicts!packages_current_verdict_fk(level,score)";
  try {
    return await rest<StoredVerdict[]>(`packages?select=${select}&or=(${encodeURIComponent(groups.join(","))})`, {
      revalidate: 60,
    });
  } catch {
    return undefined;
  }
}

export type WatchRun = { started_at: string; finished_at: string; checked: number; registered: number; errors: number };

/** The watcher's latest runs, newest first. Null if the service is down. */
export async function getWatchHistory(limit = 96): Promise<WatchRun[] | null> {
  try {
    return await rest<WatchRun[]>("rpc/public_watch_history", { method: "POST", body: JSON.stringify({ p_limit: limit }), revalidate: 60 });
  } catch {
    return null;
  }
}
