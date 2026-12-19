// Small, dependency-free charts. Each mark has a hover tooltip, colour never carries meaning
// alone (every segment is labelled), and each chart has a text equivalent for screen readers.

import type { WatchRun } from "@/lib/data";
import { absoluteTime } from "@/lib/format";

export type Segment = { label: string; value: number; color: string; note?: string };

/** A 100% bar split into labelled parts, with a legend that carries the numbers. */
export function SplitBar({ segments, title }: { segments: Segment[]; title: string }) {
  const total = segments.reduce((n, s) => n + s.value, 0);
  return (
    <figure>
      <div className="flex h-3 gap-[2px]" role="img" aria-label={`${title}: ${segments.map((s) => `${s.label} ${s.value}`).join(", ")}`}>
        {segments.map((s, i) =>
          s.value > 0 ? (
            <div
              key={s.label}
              className={`group relative h-full ${i === 0 ? "rounded-l-[4px]" : ""} ${i === segments.length - 1 ? "rounded-r-[4px]" : ""}`}
              style={{ width: `${(100 * s.value) / total}%`, background: s.color }}
            >
              <Tip>
                {s.label}: <b>{s.value}</b> ({Math.round((100 * s.value) / total)}%)
              </Tip>
            </div>
          ) : null,
        )}
      </div>
      <figcaption className="mt-3 grid gap-2 text-[13px]">
        {segments.map((s) => (
          <div key={s.label} className="flex items-baseline gap-2">
            <span className="size-2.5 shrink-0 translate-y-[1px] rounded-[2px]" style={{ background: s.color }} aria-hidden="true" />
            <span className="text-text">{s.label}</span>
            {s.note && <span className="text-muted">· {s.note}</span>}
            <span className="ml-auto font-mono tabular text-text">{s.value}</span>
          </div>
        ))}
      </figcaption>
    </figure>
  );
}

/**
 * The watcher's heartbeat over the last `hours`: one bar per run, placed by time, so a missed
 * schedule shows up as a gap. Height is names checked; colour is the run's state, with a label.
 */
export function Heartbeat({
  runs,
  hours = 24,
  now,
  expectedEveryMin = 30,
  expected,
}: {
  runs: WatchRun[];
  hours?: number;
  now: number;
  expectedEveryMin?: number;
  /** Runs expected in the window; defaults to the whole window's worth. */
  expected?: number;
}) {
  const span = hours * 3600_000;
  const start = now - span;
  const recent = runs.filter((r) => new Date(r.finished_at).getTime() >= start);
  const maxChecked = Math.max(1, ...recent.map((r) => r.checked));
  const state = (r: WatchRun) => (r.registered > 0 ? "registered" : r.errors > 0 ? "errors" : "ok");
  const color = { ok: "var(--safe)", errors: "var(--caution)", registered: "var(--block)" };
  const ticks = [0, 6, 12, 18, 24].filter((h) => h <= hours);

  return (
    <figure>
      <div
        className="relative h-24 border-b border-border"
        role="img"
        aria-label={`${recent.length} watcher runs in the last ${hours} hours; about ${expected ?? Math.round((hours * 60) / expectedEveryMin)} expected.`}
      >
        {ticks.map((h) => (
          <span key={h} className="absolute inset-y-0 border-l border-dashed border-border" style={{ left: `${(100 * (hours - h)) / hours}%` }} aria-hidden="true" />
        ))}
        {recent.map((r) => {
          const t = new Date(r.finished_at).getTime();
          const s = state(r);
          return (
            <div
              key={r.finished_at}
              className="group absolute bottom-0 w-[6px] -translate-x-1/2 rounded-t-[3px]"
              style={{ left: `${(100 * (t - start)) / span}%`, height: `${Math.max(12, (100 * r.checked) / maxChecked)}%`, background: color[s] }}
            >
              <span className="absolute -inset-x-2 inset-y-0" aria-hidden="true" />
              <Tip>
                {absoluteTime(r.finished_at)}
                <br />
                {r.checked} names checked · {r.errors} errors
                {r.registered > 0 && (
                  <>
                    <br />
                    <b>{r.registered} newly registered</b>
                  </>
                )}
              </Tip>
            </div>
          );
        })}
      </div>
      <div className="relative mt-1.5 h-4 font-mono text-[11px] text-muted tabular" aria-hidden="true">
        {ticks.map((h) => (
          <span key={h} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${(100 * (hours - h)) / hours}%` }}>
            {h === 0 ? "now" : `-${h}h`}
          </span>
        ))}
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
        <Key color={color.ok}>Clean run</Key>
        <Key color={color.errors}>Lookups failed</Key>
        <Key color={color.registered}>A watched name was registered</Key>
      </figcaption>
    </figure>
  );
}

function Key({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-[2px]" style={{ background: color }} aria-hidden="true" />
      {children}
    </span>
  );
}

/** Hover tooltip for a chart mark (the mark needs `group relative`). */
function Tip({ children }: { children: React.ReactNode }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max max-w-[220px] -translate-x-1/2 rounded-md border border-border-strong bg-surface-2 px-2.5 py-1.5 text-[12px] leading-4 text-text shadow-lg group-hover:block"
    >
      {children}
    </span>
  );
}
