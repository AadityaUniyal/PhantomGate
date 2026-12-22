import { Bot, Download, PackagePlus, Skull } from "lucide-react";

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
