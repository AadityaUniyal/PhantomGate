"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { PackageName } from "@/components/ui";
import { packagePath } from "@/lib/names";
import { VerdictBadge } from "@/components/verdict";
import type { Level } from "@/lib/types";

export type PackageRow = {
  ecosystem: "pypi" | "npm";
  name: string;
  version: string | null;
  level: Level;
  score: number;
  installTime: boolean;
  finding: string | null;
  analysed: string; // pre-formatted on the server, so server and browser render the same text
};

const LEVEL_FILTERS = ["all", "block", "caution", "safe"] as const;
const ECO_FILTERS = ["all", "npm", "pypi"] as const;
const ECO_LABEL = { all: "All", npm: "npm", pypi: "PyPI" } as const;
const SEVERITY: Record<Level, number> = { phantom: 0, block: 1, caution: 2, unknown: 3, safe: 4 };

export function PackageTable({ rows }: { rows: PackageRow[] }) {
  const [level, setLevel] = useState<(typeof LEVEL_FILTERS)[number]>("all");
  const [eco, setEco] = useState<(typeof ECO_FILTERS)[number]>("all");
  const [query, setQuery] = useState("");

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((r) => (level === "all" || r.level === level) && (eco === "all" || r.ecosystem === eco))
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .sort((a, b) => SEVERITY[a.level] - SEVERITY[b.level] || b.score - a.score || a.name.localeCompare(b.name));
  }, [rows, level, eco, query]);

  return (
    <div>
      <div className="panel flex flex-col gap-3 p-3 min-[1180px]:flex-row min-[1180px]:items-center">
        <label className="relative block min-w-0 flex-1">
          <span className="sr-only">Filter by package name</span>
          <Search size={15} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name"
            className="h-9 w-full border border-ink bg-bg pl-9 pr-3 font-mono text-[16px] outline-none placeholder:text-subtle focus:shadow-[2px_2px_0_var(--signal)] sm:text-[13px]"
          />
        </label>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2">
          <Filter label="Verdict" options={LEVEL_FILTERS} value={level} onChange={setLevel} name={(v) => (v === "all" ? "All" : v[0].toUpperCase() + v.slice(1))} count={(v) => rows.filter((r) => v === "all" || r.level === v).length} />
          <Filter label="Registry" options={ECO_FILTERS} value={eco} onChange={setEco} name={(v) => ECO_LABEL[v]} />
        </div>
      </div>

      <p className="mt-4 text-[13px] text-muted tabular" aria-live="polite">
        {shown.length} of {rows.length} packages, most severe first
      </p>

      {shown.length === 0 ? (
        <p className="panel mt-3 p-6 text-center text-[14px] text-muted">No analysed package matches these filters.</p>
      ) : (
        <>
          <ul className="panel mt-3 divide-y divide-border sm:hidden">
            {shown.map((r) => (
              <li key={`${r.ecosystem}:${r.name}`}>
                <Link href={packagePath(r.ecosystem, r.name)} className="flex items-start gap-3 px-4 py-3 active:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <PackageName ecosystem={r.ecosystem} name={r.name} link={false} />
                      <VerdictBadge level={r.level} size="sm" />
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-muted">{r.finding ?? "No findings"}</p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-subtle tabular">
                      <span>{r.version ?? "–"}</span>
                      <span>risk {Math.round(r.score)}</span>
                      <span>{r.analysed}</span>
                      {r.installTime && (
                        <span className="border border-caution px-1.5 uppercase leading-4 tracking-[0.08em] text-caution">install-time</span>
                      )}
                    </p>
                  </div>
                  <ChevronRight size={16} aria-hidden="true" className="mt-1 shrink-0 text-subtle" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="panel mt-3 hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[720px] border-collapse text-left text-[14px]">
            <thead>
              <tr className="border-b-[1.5px] border-ink">
                <th scope="col" className="label px-4 py-2.5 font-normal">Package</th>
                <th scope="col" className="label px-4 py-2.5 font-normal">Version</th>
                <th scope="col" className="label px-4 py-2.5 font-normal">Verdict</th>
                <th scope="col" className="label px-4 py-2.5 text-right font-normal">Risk</th>
                <th scope="col" className="label px-4 py-2.5 font-normal">Top finding</th>
                <th scope="col" className="label px-4 py-2.5 font-normal">Analysed</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={`${r.ecosystem}:${r.name}`} className="border-b border-border last:border-b-0 hover:bg-surface-2">
                  <td className="max-w-[240px] px-4 py-2.5">
                    <PackageName ecosystem={r.ecosystem} name={r.name} />
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[13px] text-muted">{r.version ?? "–"}</td>
                  <td className="px-4 py-2.5">
                    <VerdictBadge level={r.level} size="sm" />
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular">{Math.round(r.score)}</td>
                  <td className="px-4 py-2.5 text-[13px] leading-5 text-muted">
                    {r.finding ?? "No findings"}
                    {r.installTime && (
                      <span className="ml-2 inline-block border border-caution px-1.5 font-mono text-[10px] uppercase leading-4 tracking-[0.08em] text-caution">
                        install-time
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-[13px] text-muted">{r.analysed}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </div>
  );
}

function Filter<T extends string>({
  label,
  options,
  value,
  onChange,
  name,
  count,
}: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  name: (v: T) => string;
  count?: (v: T) => number;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
      <legend className="sr-only">{label}</legend>
      <span className="label" aria-hidden="true">
        {label}
      </span>
      <span className="flex divide-x divide-border-strong border border-border-strong sm:inline-flex">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            aria-pressed={value === o}
            onClick={() => onChange(o)}
            className={`flex-1 whitespace-nowrap px-2.5 py-1.5 font-mono sm:flex-none sm:py-1 text-[12px] transition-colors duration-[var(--dur-instant)] focus-visible:relative ${
              value === o ? "bg-ink text-bg" : "text-muted hover:bg-surface-2 hover:text-text"
            }`}
          >
            {name(o)}
            {count && <span className="ml-1.5 tabular opacity-70">{count(o)}</span>}
          </button>
        ))}
      </span>
    </fieldset>
  );
}
