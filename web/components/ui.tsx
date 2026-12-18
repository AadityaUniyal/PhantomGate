import Link from "next/link";
import { ECOSYSTEM_LABEL, packagePath, type Ecosystem } from "@/lib/names";
import { absoluteTime, relativeTime } from "@/lib/format";

export function LiveIndicator({ label = "Live" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-muted">
      <span className="live-dot size-2 rounded-full bg-safe" aria-hidden="true" />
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

export function Stat({ value, label, note }: { value: string; label: string; note?: React.ReactNode }) {
  return (
    <div className="panel p-5">
      <div className="font-mono text-[28px] leading-9 tabular">{value}</div>
      <div className="mt-1 text-[14px] text-text">{label}</div>
      {note && <div className="mt-1 text-[13px] leading-5 text-muted">{note}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed border-border-strong px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      <div className="mx-auto mt-2 max-w-prose text-[14px] leading-[22px] text-muted">{children}</div>
    </div>
  );
}

export function Terminal({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <figure className="panel overflow-hidden">
      <figcaption className="flex items-center gap-2 border-b border-border px-4 py-2 text-[12px] text-muted">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-surface-2" />
          <span className="size-2.5 rounded-full bg-surface-2" />
          <span className="size-2.5 rounded-full bg-surface-2" />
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
