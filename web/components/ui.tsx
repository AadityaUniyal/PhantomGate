import Link from "next/link";
import { ECOSYSTEM_LABEL, packagePath, type Ecosystem } from "@/lib/names";
import { absoluteTime, relativeTime } from "@/lib/format";

export function LiveIndicator({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <span className="relative flex size-2" aria-hidden="true">
        <span className="live-ping absolute inline-flex size-full rounded-full bg-safe opacity-60" />
        <span className="relative inline-flex size-2 rounded-full bg-safe" />
      </span>
      {label}
    </span>
  );
}

export function EcosystemChip({ ecosystem }: { ecosystem: Ecosystem }) {
  return (
    <span className="rounded-[4px] border border-border-strong px-1.5 py-px font-sans text-[12px] leading-4 text-muted">
      {ECOSYSTEM_LABEL[ecosystem]}
    </span>
  );
}

/** Package names are always set in mono, with their ecosystem. */
export function PackageName({ ecosystem, name, link = true }: { ecosystem: Ecosystem; name: string; link?: boolean }) {
  const inner = (
    <span className="inline-flex min-w-0 items-center gap-2">
      <EcosystemChip ecosystem={ecosystem} />
      <span className="truncate font-mono">{name}</span>
    </span>
  );
  return link ? (
    <Link href={packagePath(ecosystem, name)} className="min-w-0 hover:underline">
      {inner}
    </Link>
  ) : (
    inner
  );
}

export function Time({ iso }: { iso: string }) {
  return (
    <time dateTime={iso} title={absoluteTime(iso)} className="tabular" suppressHydrationWarning>
      {relativeTime(iso)}
    </time>
  );
}

export function Stat({
  value,
  label,
  note,
  icon,
}: {
  value: string;
  label: string;
  note?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="spotlight panel p-5">
      <div className="absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-accent/50 to-transparent" aria-hidden="true" />
      <div className="flex items-start justify-between gap-3">
        <div className="font-mono text-[30px] font-medium leading-9 tracking-tight tabular">{value}</div>
        {icon && (
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-surface-2 text-accent" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2 text-[14px] text-text">{label}</div>
      {note && <div className="mt-1 text-[13px] leading-5 text-muted">{note}</div>}
    </div>
  );
}

/** The heading block every app page opens with. */
export function PageHeader({
  icon,
  kicker,
  title,
  children,
  aside,
}: {
  icon?: React.ReactNode;
  kicker?: string;
  title: string;
  children?: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-3">
          {icon && (
            <span
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/30 bg-[var(--phantom-bg)] text-accent shadow-[0_0_24px_-6px_var(--accent)]"
              aria-hidden="true"
            >
              {icon}
            </span>
          )}
          {kicker && <p className="font-serif text-[19px] italic text-accent">{kicker}</p>}
        </div>
        <h1 className="mt-4 text-[32px] font-semibold leading-10 sm:text-[38px] sm:leading-[46px]">{title}</h1>
        {children && <div className="mt-3 max-w-2xl text-[15px] leading-6 text-muted">{children}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="dot-grid rounded-[14px] border border-dashed border-border-strong px-6 py-12 text-center">
      <svg width="40" height="40" viewBox="0 0 20 20" aria-hidden="true" className="mx-auto mb-4 opacity-80">
        <circle cx="10" cy="10" r="8" fill="none" stroke="var(--border-strong)" strokeDasharray="2 2.5" />
        <circle cx="10" cy="10" r="3.5" fill="none" stroke="var(--accent)" strokeWidth="1.25" strokeDasharray="2 2" />
      </svg>
      <p className="font-medium">{title}</p>
      <div className="mx-auto mt-2 max-w-prose text-[14px] leading-[22px] text-muted">{children}</div>
    </div>
  );
}

export function Terminal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="panel overflow-hidden">
      <figcaption className="flex items-center gap-2 border-b border-border bg-surface-2/50 px-4 py-2 text-[12px] text-muted">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
        </span>
        {title}
      </figcaption>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-5">{children}</pre>
    </figure>
  );
}

export function Kicker({ children }: { children: React.ReactNode }) {
  return <p className="font-serif text-[20px] italic leading-7 text-accent">{children}</p>;
}

export function ServiceDown() {
  return (
    <EmptyState title="The database could not be reached">
      This view reads live data from Supabase, which did not answer. Nothing is wrong with your browser; try again in a
      minute.
    </EmptyState>
  );
}
