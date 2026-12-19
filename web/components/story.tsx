import { ArrowRight, Bot, Download, PackagePlus, Skull } from "lucide-react";

/** A numbered chapter of the home page story, with its numeral set large in outline. */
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
    <section id={id} aria-labelledby={`${id}-h`} className="reveal relative mx-auto max-w-[1200px] scroll-mt-24 px-6 pt-32">
      <div className="relative">
        <span
          aria-hidden="true"
          className="outline-num pointer-events-none absolute -top-16 right-0 select-none font-mono text-[160px] font-semibold leading-none opacity-70 sm:-top-20 sm:text-[220px] lg:-left-2 lg:right-auto lg:-top-24 lg:text-[260px] lg:opacity-40"
        >
          {n}
        </span>
        <div className="relative flex items-center gap-3 text-[13px] text-muted">
          <span className="rounded-full border border-accent/40 bg-[var(--phantom-bg)] px-2.5 py-0.5 font-mono tabular text-accent">
            {n}
          </span>
          <span className="font-serif text-[20px] italic text-accent">{kicker}</span>
        </div>
        <h2
          id={`${id}-h`}
          className="text-gradient relative mt-5 max-w-3xl text-[34px] font-semibold leading-[42px] sm:text-[46px] sm:leading-[54px]"
        >
          {title}
        </h2>
        {lede && <div className="relative mt-5 max-w-2xl text-[17px] leading-7 text-muted">{lede}</div>}
      </div>
      {children && <div className="relative mt-12">{children}</div>}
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
      className="inline-block translate-y-[2px] rounded-[3px] bg-text/80 align-baseline"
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

/** A big measured figure with its source line. */
export function Figure({ value, label, note }: { value: string; label: string; note?: React.ReactNode }) {
  return (
    <div className="spotlight panel group p-5">
      <div className="absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-accent/70 to-transparent" aria-hidden="true" />
      <div className="font-mono text-[44px] font-medium leading-[52px] tracking-tight tabular text-text">{value}</div>
      <div className="mt-2 text-[15px] text-text">{label}</div>
      {note && <div className="mt-1 text-[13px] leading-5 text-muted">{note}</div>}
    </div>
  );
}
