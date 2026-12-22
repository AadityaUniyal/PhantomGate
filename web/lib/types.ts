import type { Ecosystem } from "./names";

export type Level = "safe" | "caution" | "block" | "phantom" | "unknown";
export type Severity = "info" | "warning" | "critical";

export type Reason = {
  signal?: string;
  code?: string;
  weight?: number;
  message: string;
  /** Static analysis: where the pattern was found, and the line it was found on. */
  file?: string;
  line?: number;
  evidence?: string;
  install_time?: boolean;
};

/** One row of the analysed-packages list. */
export type AnalysedPackage = {
  ecosystem: "pypi" | "npm";
  name: string;
  latest_version: string | null;
  verdict: { level: Level; score: number; reasons: Reason[]; created_at: string } | null;
  versions: { version: string; has_install_hooks: boolean | null }[];
};

export type Verdict = {
  level: Level;
  score: number;
  reasons: Reason[];
  engine_version: string;
  created_at: string;
};

export type Alert = {
  id: number;
  severity: Severity;
  kind: string;
  title: string;
  details: Record<string, unknown> | null;
  created_at: string;
  package: { ecosystem: Ecosystem; name: string } | null;
};

export type Phantom = {
  ecosystem: Ecosystem;
  name: string;
  status: string;
  occurrences: number;
  distinct_models: number;
  distinct_prompts: number;
  first_harvested_at: string | null;
  registered_detected_at: string | null;
};

export type PackageReport = {
  id: number;
  ecosystem: Ecosystem;
  name: string;
  normalized_name: string;
  exists_on_registry: boolean | null;
  registry_created_at: string | null;
  latest_version: string | null;
  maintainer_count: number | null;
  repository_url: string | null;
  weekly_downloads: number | null;
  last_checked_at: string | null;
  created_at: string;
  verdict: Verdict | null;
  signals: { kind: string; weight: number; evidence: Record<string, unknown> | null; engine_version: string; detected_at: string }[];
  versions: { version: string; published_at: string | null; has_install_hooks: boolean | null; artifact_sha256: string | null }[];
  history: { level: Level; score: number; engine_version: string; created_at: string }[];
  phantom: {
    occurrences: number;
    distinct_models: number;
    distinct_prompts: number;
    first_harvested_at: string | null;
    registered_detected_at: string | null;
  }[];
};

export type PublicStats = {
  harvest: { runs: number; models: string[]; responses: number; last_run_at: string | null };
  phantoms: {
    total: number;
    occurrences: number;
    npm: number;
    pypi: number;
    multi_model: number;
    registered: number;
    open: number;
    refused: number;
    watched: number;
  };
  watch: { runs: number; last: { finished_at: string; checked: number; registered: number; errors: number } | null };
  analysis: { packages: number; safe: number; caution: number; block: number; phantom: number };
  alerts: number;
};

/** One row of a /api/check response. */
export type CheckResult =
  | { ecosystem: Ecosystem; name: string; status: "analysed"; level: Level; score: number }
  | { ecosystem: Ecosystem; name: string; status: "exists" | "missing" | "error" };
