import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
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
    <span className="border border-ink px-1 py-px font-mono text-[10px] font-medium uppercase leading-4 tracking-[0.06em] text-text">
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
    <div className="panel relative p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="label">{label}</span>
        {icon && (
          <span className="text-muted" aria-hidden="true">
            {icon}
          </span>
        )}
      </div>
      <div className="display mt-3 text-[48px] leading-none tabular">{value}</div>
      {note && <div className="mt-3 border-t border-dashed border-border-strong pt-2 text-[13px] leading-5 text-muted">{note}</div>}
    </div>
  );
}

/** The heading block every app page opens with, set like the title block of a form. */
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
    <div className="border-b-[1.5px] border-ink pb-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {icon && (
          <span className="grid size-8 place-items-center border-[1.5px] border-ink bg-signal text-on-signal" aria-hidden="true">
            {icon}
          </span>
        )}
        {kicker && <p className="label">{kicker}</p>}
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      <h1 className="display mt-4 text-[44px] uppercase leading-[0.95] sm:text-[60px]">{title}</h1>
      {children && <div className="mt-4 max-w-2xl text-[15px] leading-6 text-muted">{children}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid-paper border-[1.5px] border-dashed border-border-strong px-6 py-12 text-center">
      <p className="label">Log entry</p>
      <p className="display mt-2 text-[26px] uppercase leading-7">{title}</p>
      <div className="mx-auto mt-3 max-w-prose text-[14px] leading-[22px] text-muted">{children}</div>
    </div>
  );
}

export function Terminal({ title, copy, children }: { title: string; copy?: string; children: React.ReactNode }) {
  return (
    // Terminals are always black, so they carry the dark theme with them: tokens used inside
    // (text-muted, text-safe…) then resolve to colours that read on black.
    <figure data-theme="dark" className="overflow-hidden border-[1.5px] border-[#16140f] bg-[#16140f] text-text">
      <figcaption className="flex items-center gap-2 border-b border-[#3a362f] px-4 py-2 font-mono text-[11px] uppercase tracking-[0.1em] text-[#aaa394]">
        <span className="size-2 bg-[#f5c400]" aria-hidden="true" />
        {title}
        {copy && <CopyButton text={copy} className="ml-auto text-[#aaa394]" />}
      </figcaption>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-5">{children}</pre>
    </figure>
  );
}

export function ServiceDown() {
  return (
    <EmptyState title="The database could not be reached">
      This view reads live data from Supabase, which did not answer. Nothing is wrong with your browser; try again in a
      minute.
    </EmptyState>
  );
}
