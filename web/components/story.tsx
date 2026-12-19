import { ArrowRight, Bot, Download, PackagePlus, Skull } from "lucide-react";

/** A numbered section of the home page story, headed like a section of an inspection form. */
export function Chapter({
  id,
  n,
  kicker,
  title,
  lede,
  children,
}: {
  id: string;
  n: string;
  kicker: string;
  title: React.ReactNode;
  lede?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="reveal mx-auto max-w-[1200px] scroll-mt-24 px-6 pt-28">
      <div className="flex items-stretch border-y-[1.5px] border-ink">
        <span className="display grid min-w-[84px] place-items-center bg-ink px-3 text-[52px] leading-none text-bg tabular" aria-hidden="true">
          {n}
        </span>
        <div className="flex flex-col justify-center px-4 py-2">
          <span className="label">Section {n}</span>
          <span className="display text-[22px] uppercase leading-7 tracking-[0.03em]">{kicker}</span>
        </div>
      </div>
      <h2 id={`${id}-h`} className="display mt-8 max-w-4xl text-[38px] leading-[1.02] sm:text-[52px]">
        {title}
      </h2>
      {lede && <div className="mt-5 max-w-2xl text-[17px] leading-7 text-muted">{lede}</div>}
      {children && <div className="mt-12">{children}</div>}
    </section>
  );
}

/** A name that must not be published, shown as a redaction bar. */
export function Redacted({ chars = 10, label = "invented name, redacted" }: { chars?: number; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-block translate-y-[2px] bg-text align-baseline"
      style={{ width: `${chars * 0.6}em`, height: "1em" }}
    />
  );
}

export const ATTACK = [
  {
    Icon: Bot,
    title: "A model invents a name",
    body: "Asked for code, an assistant tells you to install a package that has never existed.",
  },
  {
    Icon: PackagePlus,
    title: "Someone registers it",
    body: "Registries are first come, first served. Anyone can publish under an unclaimed name in minutes.",
  },
  {
    Icon: Download,
    title: "The next person installs it",
    body: "A developer, or an agent with a terminal, copies the same command. No exploit needed: the victim types it.",
  },
  {
    Icon: Skull,
    title: "Install-time code runs",
    body: "npm lifecycle scripts and Python source builds run code during install, with your files, keys and CI secrets in reach.",
  },
];

export const GATE = [
  {
    name: "Predict",
    status: "built",
    body: "Run coding prompts through models and record every package they recommend that does not exist, before an attacker does.",
  },
  {
    name: "Watch",
    status: "built",
    body: "Check PyPI and npm every 30 minutes for anyone registering one of those names, and raise an alert when they do.",
  },
  {
    name: "Analyze",
    status: "static analysis built · sandbox planned",
    body: "Read what was published without running it, looking for install hooks that steal credentials or phone home.",
  },
  {
    name: "Enforce",
    status: "CLI and GitHub Action built · proxy planned",
    body: "Stop the install where it happens: in the terminal, and in CI on every pull request that adds a dependency.",
  },
];

/** The attack chain on top, the PhantomGate stage that breaks each link underneath. */
export function AttackChain() {
  return (
    <div className="grid gap-x-4 gap-y-8 lg:grid-cols-4 lg:gap-y-0">
      {ATTACK.map((a, i) => {
        const g = GATE[i];
        return (
          <div key={a.title} className="flex flex-col lg:row-span-3 lg:grid lg:grid-rows-subgrid">
            <div className="panel relative p-5">
              <div className="flex items-center justify-between">
                <a.Icon size={18} strokeWidth={1.5} className="text-block" aria-hidden="true" />
                <span className="font-mono text-[12px] text-muted tabular">attack · {i + 1}/4</span>
              </div>
              <h3 className="mt-3 text-[16px] font-semibold">{a.title}</h3>
              <p className="mt-2 text-[14px] leading-[22px] text-muted">{a.body}</p>
              {i < ATTACK.length - 1 && (
                <ArrowRight
                  size={16}
                  strokeWidth={1.5}
                  className="absolute -right-[18px] top-1/2 hidden -translate-y-1/2 text-subtle lg:block"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="mx-auto h-6 w-px border-l border-dashed border-accent" aria-hidden="true" />
            <div className="rounded-[10px] border border-accent/40 bg-[var(--phantom-bg)] p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="font-semibold text-accent">{g.name}</h3>
                <span className="text-right text-[12px] leading-4 text-muted">{g.status}</span>
              </div>
              <p className="mt-2 text-[14px] leading-[22px] text-text/90">{g.body}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** A big measured figure, entered like a line in a ledger. */
export function Figure({ value, label, note }: { value: string; label: string; note?: React.ReactNode }) {
  return (
    <div className="border-t-[1.5px] border-ink pt-3">
      <div className="display text-[64px] leading-none tabular">{value}</div>
      <div className="mt-2 text-[15px] font-medium leading-5">{label}</div>
      {note && <div className="mt-3 text-[13px] leading-5 text-muted">{note}</div>}
    </div>
  );
}
