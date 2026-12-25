"use client";

import { CircleCheckBig, Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PackageName } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import { MAX_PACKAGES, parseInput, type Ref } from "@/lib/manifest";
import { ECOSYSTEM_LABEL, type Ecosystem } from "@/lib/names";
import type { CheckResult } from "@/lib/types";

const EXAMPLES: { label: string; eco: Ecosystem; text: string }[] = [
  {
    label: "AI answer",
    eco: "pypi",
    text: "pip install fastapi uvicorn[standard]\npip install phantomgate-selftest-unregistered\nnpm install -D @types/node",
  },
  {
    label: "requirements.txt",
    eco: "pypi",
    text: "# requirements.txt\nrequests>=2.31\nFlask==3.0.3\nnumpy\npandas[performance]\n-r dev-requirements.txt\n./vendor/local-package",
  },
  {
    label: "package.json",
    eco: "npm",
    text: JSON.stringify(
      { name: "my-app", dependencies: { next: "^16.0.0", react: "^19.0.0", zod: "^3.23.0" }, devDependencies: { typescript: "^5.6.0", "@types/node": "^22.0.0" } },
      null,
      2,
    ),
  },
];

// Most severe first, so the answer to "can I install this?" is at the top.
const ORDER = ["missing", "block", "caution", "error", "exists", "safe", "unknown", "phantom"];
const rank = (r: CheckResult) => {
  const key = r.status === "analysed" ? (r.level === "phantom" ? "missing" : r.level) : r.status;
  return ORDER.indexOf(key);
};

type Row = CheckResult & { line: number };

export function Checker() {
  const [text, setText] = useState("");
  const [fallback, setFallback] = useState<Ecosystem>("pypi");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [serviceDown, setServiceDown] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(() => parseInput(text, fallback), [text, fallback]);

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    if (loading) return;
    if (parsed.packages.length === 0) {
      setError("No package names found. Paste a requirements.txt, a package.json, install commands, or pypi:/npm: names.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ packages: parsed.packages.map(({ ecosystem, name }) => ({ ecosystem, name })) }),
      });
      const data = (await res.json()) as { results?: CheckResult[]; service?: string; error?: string };
      if (!res.ok || !data.results) throw new Error(data.error ?? `The check failed (${res.status})`);
      const lineOf = new Map(parsed.packages.map((p: Ref) => [`${p.ecosystem}:${p.name}`, p.line]));
      setRows(
        data.results
          .map((r) => ({ ...r, line: lineOf.get(`${r.ecosystem}:${r.name}`) ?? 0 }))
          .sort((a, b) => rank(a) - rank(b) || a.line - b.line),
      );
      setServiceDown(data.service === "unavailable");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The check failed");
      setRows(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
      <form onSubmit={run} className="flex flex-col">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="label" id="examples-label">
            Examples
          </span>
          <div role="group" aria-labelledby="examples-label" className="inline-flex divide-x divide-ink border border-ink">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                onClick={() => {
                  setText(ex.text);
                  setFallback(ex.eco);
                  setRows(null);
                  setError(null);
                }}
                className="whitespace-nowrap px-2.5 py-1 font-mono text-[12px] transition-colors hover:bg-signal hover:text-on-signal focus-visible:relative"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <label htmlFor="manifest" className="sr-only">
          Paste a manifest or install commands
        </label>
        <textarea
          id="manifest"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) run();
          }}
          spellCheck={false}
          placeholder={"Paste a requirements.txt, a package.json,\nor the install commands an AI gave you.\n\npip install fastapi\nnpm install chalk\npypi:requests npm:@types/node"}
          className="mt-3 min-h-[320px] flex-1 resize-y border-[1.5px] border-ink bg-surface-1 p-4 shadow-[4px_4px_0_var(--shadow-ink)] font-mono text-[13px] leading-5 outline-none placeholder:text-subtle focus:border-accent"
        />

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
          <fieldset className="flex items-center gap-1 text-[13px]">
            <legend className="sr-only">Ecosystem for plain names</legend>
            <span className="mr-1 text-muted">Plain names are</span>
            {(["pypi", "npm"] as const).map((eco) => (
              <label
                key={eco}
                className={`cursor-pointer border px-2.5 py-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${
                  fallback === eco ? "border-ink bg-ink text-bg" : "border-border-strong text-muted hover:text-text"
                }`}
              >
                <input type="radio" name="eco" value={eco} checked={fallback === eco} onChange={() => setFallback(eco)} className="sr-only" />
                {ECOSYSTEM_LABEL[eco]}
              </label>
            ))}
          </fieldset>
          <span className="text-[13px] text-muted tabular" aria-live="polite">
            {parsed.packages.length} package{parsed.packages.length === 1 ? "" : "s"}
            {parsed.skipped.length > 0 && ` · ${parsed.skipped.length} skipped`}
            {parsed.truncated > 0 && ` · ${parsed.truncated} over the ${MAX_PACKAGES} limit`}
          </span>
          <button
            type="submit"
            disabled={loading}
            className="btn-primary ml-auto inline-flex h-10 items-center gap-2 px-4 text-[13px] uppercase tracking-[0.08em] disabled:opacity-60"
          >
            {loading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={16} aria-hidden="true" />}
            {loading ? "Checking…" : "Check packages"}
          </button>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-[14px] text-block">
            {error}
          </p>
        )}
      </form>

      <section aria-label="Results" aria-busy={loading}>
        {rows ? (
          <Results rows={rows} skipped={parsed.skipped} serviceDown={serviceDown} />
        ) : (
          <div className="grid h-full min-h-[320px] place-items-center border-[1.5px] border-dashed grid-paper border-border-strong p-8 text-center">
            <div className="max-w-sm">
              <ShieldCheck size={28} strokeWidth={1.25} className="mx-auto text-accent" aria-hidden="true" />
              <p className="mt-3 font-medium">Results appear here</p>
              <p className="mt-1 text-[14px] leading-[22px] text-muted">
                Each package is checked against PhantomGate&apos;s analysis and against PyPI or npm, most severe first. Press{" "}
                <kbd className="border border-border-strong px-1 font-mono text-[12px]">Ctrl</kbd>+
                <kbd className="border border-border-strong px-1 font-mono text-[12px]">Enter</kbd> to run.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function Results({ rows, skipped, serviceDown }: { rows: Row[]; skipped: { line: number; text: string; reason: string }[]; serviceDown: boolean }) {
  const missing = rows.filter((r) => r.status === "missing" || (r.status === "analysed" && r.level === "phantom")).length;
  const risky = rows.filter((r) => r.status === "analysed" && (r.level === "block" || r.level === "caution")).length;
  const failed = rows.filter((r) => r.status === "error").length;
  const clean = missing === 0 && risky === 0 && failed === 0;

  // Move focus to the verdict when a check finishes. On a phone the results sit below the form, out
  // of sight; focus scrolls them into view and makes a screen reader read the summary.
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => summary.current?.focus(), [rows]);

  return (
    <div className="arrive">
      <div
        ref={summary}
        tabIndex={-1}
        className={`panel flex scroll-mt-24 items-start gap-3 p-4 outline-none ${clean ? "" : "border-phantom/50"}`}
      >
        {clean ? (
          <CircleCheckBig size={20} className="mt-0.5 shrink-0 text-safe" aria-hidden="true" />
        ) : (
          <span className="mt-0.5 shrink-0">
            <VerdictBadge level={missing ? "phantom" : risky ? "caution" : "unknown"} size="sm" />
          </span>
        )}
        <p className="text-[14px] leading-[22px]">
          {clean ? (
            <>{rows.length === 1 ? "The package exists on its registry and is not flagged." : `All ${rows.length} packages exist on their registries and none is flagged.`}</>
          ) : (
            <>
              {missing > 0 && <strong>{missing} {missing === 1 ? "does" : "do"} not exist. </strong>}
              {risky > 0 && <strong>{risky} flagged by analysis. </strong>}
              {failed > 0 && <>{failed} could not be checked. </>}
              <span className="text-muted">Don&apos;t install the flagged ones until you know what they are.</span>
            </>
          )}
        </p>
      </div>
      {serviceDown && (
        <p className="mt-3 text-[13px] text-muted">
          PhantomGate&apos;s analysis database did not answer, so these are registry checks only.
        </p>
      )}

      <ul className="panel mt-4 overflow-hidden">
        {rows.map((r) => (
          <li key={`${r.ecosystem}:${r.name}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-3 last:border-b-0">
            <span className="w-[104px] shrink-0">
              <Status row={r} />
            </span>
            <span className="min-w-0 flex-1">
              <PackageName ecosystem={r.ecosystem} name={r.name} />
            </span>
            {r.line > 0 && <span className="font-mono text-[12px] text-muted tabular">line {r.line}</span>}
            <p className="w-full pl-0 text-[13px] leading-5 text-muted sm:pl-[116px]">{explain(r)}</p>
          </li>
        ))}
      </ul>

      {skipped.length > 0 && (
        <details className="mt-4 text-[13px]">
          <summary className="cursor-pointer text-muted hover:text-text">
            {skipped.length} line{skipped.length === 1 ? "" : "s"} not checked
          </summary>
          <ul className="mt-2 space-y-1 text-muted">
            {skipped.map((s, i) => (
              <li key={i}>
                <span className="font-mono tabular">line {s.line}</span> · <span className="font-mono text-text">{s.text || "—"}</span> · {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Status({ row }: { row: Row }) {
  if (row.status === "analysed") return <VerdictBadge level={row.level} size="sm" />;
  if (row.status === "missing") return <VerdictBadge level="phantom" size="sm" />;
  if (row.status === "error") return <VerdictBadge level="unknown" size="sm" />;
  return (
    <span className="inline-flex h-6 items-center gap-1 border border-border-strong px-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
      Exists
    </span>
  );
}

function explain(r: Row): string {
  const reg = ECOSYSTEM_LABEL[r.ecosystem];
  switch (r.status) {
    case "analysed":
      return `PhantomGate analysis: ${r.level}, risk ${Math.round(r.score)}/100. Open the report for the evidence.`;
    case "missing":
      return `No package with this name exists on ${reg}. It may be an AI hallucination — anyone could register it, so don't install a lookalike.`;
    case "error":
      return `${reg} did not answer in time. Try again in a minute.`;
    default:
      return `Exists on ${reg}. Not analysed by PhantomGate yet; existing doesn't mean safe — the CLI also scores its age, maintainers and install scripts.`;
  }
}
