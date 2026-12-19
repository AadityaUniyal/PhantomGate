import { BY_LANGUAGE, MODELS, pct } from "@/lib/research";

const SERIES = [
  { key: "node", label: "Node.js prompts", swatch: "bg-series-1" },
  { key: "python", label: "Python prompts", swatch: "bg-series-2" },
] as const;

const MAX = 20; // axis runs 0–20%, above the highest rate (16.2%)
const TICKS = [0, 5, 10, 15, 20];

function Bar({ value, label, swatch, model }: { value: string; label: string; swatch: string; model: string }) {
  const w = (pct(value) / MAX) * 100;
  return (
    <div className="group relative flex h-5 items-center">
      <div className={`h-3 rounded-r-[4px] ${swatch}`} style={{ width: `${w}%` }} />
      <span className="ml-2 font-mono text-[12px] tabular text-text">{value}</span>
      {/* hover target bigger than the mark */}
      <span className="absolute inset-y-[-3px] left-0 right-0" aria-hidden="true" />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden whitespace-nowrap rounded-md border border-border-strong bg-[var(--bg)] px-2.5 py-1.5 text-[12px] shadow-lg group-hover:block"
        style={{ marginLeft: `${Math.min(w, 70)}%` }}
      >
        <span className="font-mono">{model}</span> · {label}: <span className="font-mono tabular">{value}</span> of mentions did not exist
      </span>
    </div>
  );
}

/**
 * How often each model invented a package, split by prompt language. One axis, two series
 * with a legend and direct value labels, hover detail, and a table view for the same numbers.
 */
export function ModelChart() {
  return (
    <figure className="spectral p-5 sm:p-6">
      <figcaption>
        <p className="text-[15px] font-semibold">Share of package mentions that did not exist</p>
        <p className="mt-1 text-[13px] text-muted">
          Every model invented more on Node.js prompts — overall {BY_LANGUAGE.node} against {BY_LANGUAGE.python}.
        </p>
      </figcaption>

      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-muted" aria-label="Legend">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className={`size-2.5 rounded-sm ${s.swatch}`} aria-hidden="true" />
            {s.label}
          </li>
        ))}
      </ul>

      <div className="mt-5 space-y-5" aria-hidden="true">
        {MODELS.map((m) => (
          <div key={m.model} className="grid grid-cols-[96px_1fr] items-center gap-3 sm:grid-cols-[120px_1fr]">
            <span className="font-mono text-[12px] text-muted">{m.model}</span>
            <div className="relative space-y-1">
              {SERIES.map((s) => (
                <Bar key={s.key} value={m[s.key]} label={s.label} swatch={s.swatch} model={m.model} />
              ))}
            </div>
          </div>
        ))}
        <div className="grid grid-cols-[96px_1fr] gap-3 sm:grid-cols-[120px_1fr]">
          <span />
          <div className="relative h-4 border-t border-border">
            {TICKS.map((t) => (
              <span
                key={t}
                className="absolute top-1 -translate-x-1/2 font-mono text-[11px] tabular text-subtle"
                style={{ left: `${(t / MAX) * 100}%` }}
              >
                {t}%
              </span>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-6 text-[13px]">
        <summary className="cursor-pointer text-muted hover:text-text">View as table</summary>
        <table className="mt-3 w-full text-left">
          <thead className="text-muted">
            <tr>
              <th className="py-1 font-normal">Model</th>
              <th className="py-1 font-normal">Node.js</th>
              <th className="py-1 font-normal">Python</th>
              <th className="py-1 font-normal">All (95% CI)</th>
            </tr>
          </thead>
          <tbody className="font-mono tabular">
            {MODELS.map((m) => (
              <tr key={m.model} className="border-t border-border">
                <td className="py-1.5">{m.model}</td>
                <td>{m.node}</td>
                <td>{m.python}</td>
                <td>
                  {m.rate} <span className="text-muted">({m.ci})</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
