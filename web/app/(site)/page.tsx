import Link from "next/link";
import { ArrowDown, ArrowRight, Boxes, GitPullRequest, Package, SquareTerminal } from "lucide-react";
import { Stamp } from "@/components/verdict";
import { AlertRow } from "@/components/alerts";
import { CopyButton } from "@/components/copy-button";
import { HeroDemo } from "@/components/hero-demo";
import { SearchBox } from "@/components/search-box";
import { ModelChart } from "@/components/model-chart";
import { ProductTour } from "@/components/product-tour";
import { ScrollStory } from "@/components/scroll-story";
import { Chapter, Figure } from "@/components/story";
import { EmptyState, LiveIndicator, ServiceDown, Stat, Time } from "@/components/ui";
import { CLI_INSTALL, REPO_URL } from "@/lib/config";
import { getAlerts, getStats } from "@/lib/data";
import { number, percent } from "@/lib/format";

export const revalidate = 60;

// Measured by the harvester on 17 Dec 2026 (harvester/RESULTS.md): three small local models,
// 60 prompts, 3 samples each. Fixed figures from that study; the live counts come from the database.
const MEASURED = {
  responses: 540,
  mentions: 874,
  missing: 86,
  node: { missing: 57, mentions: 437 },
  python: { missing: 29, mentions: 437 },
  singleModel: 74,
  candidates: 75,
};

const RESULTS_URL = `${REPO_URL}/blob/main/harvester/RESULTS.md`;

const EXAMPLES = [
  { label: "pypi:requests", href: "/p/pypi/requests" },
  { label: "npm:esbuild", href: "/p/npm/esbuild" },
];

const WORKS_WITH = [
  { Icon: Package, label: "PyPI", note: "requirements, pyproject" },
  { Icon: Boxes, label: "npm", note: "package.json, package-lock" },
  { Icon: SquareTerminal, label: "Terminal", note: "the phantomgate CLI" },
  { Icon: GitPullRequest, label: "GitHub Actions", note: "fails risky PRs" },
];

const CHAPTERS = [
  { id: "slip", label: "The slip" },
  { id: "trap", label: "The trap" },
  { id: "proof", label: "The proof" },
  { id: "tour", label: "Your move" },
];

export default async function Home() {
  const [stats, alerts] = await Promise.all([getStats(), getAlerts(5)]);
  const p = stats?.phantoms;

  return (
    <>
      {/* Prologue */}
      <section className="grid-paper border-b-[1.5px] border-ink">
        <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-6 pb-14 pt-12 sm:pt-16 lg:grid-cols-[1.08fr_1fr]">
          <div>
            <Link
              href="/feed"
              className="rise inline-flex items-stretch border-[1.5px] border-ink bg-surface-1 text-[12px] font-medium uppercase tracking-[0.08em] transition-colors hover:bg-surface-2"
            >
              <span className="flex items-center gap-2 bg-ink px-2.5 text-bg">
                <LiveIndicator label="" /> Live
              </span>
              <span className="flex items-center gap-1.5 px-2.5 py-1">
                Watching PyPI and npm every 30 minutes <ArrowRight size={12} aria-hidden="true" />
              </span>
            </Link>
            <p className="rise rise-1 mt-8 font-mono text-[13px] uppercase tracking-[0.12em] text-muted">
              Your AI suggested a package.
            </p>
            <h1 className="display rise rise-2 mt-3 text-[52px] uppercase leading-[0.9] sm:text-[88px]">
              Does it <span className="highlight">exist?</span>
              <br /> And should it?
            </h1>
            <p className="rise rise-3 mt-7 max-w-xl text-[18px] leading-7 text-muted">
              AI assistants sometimes recommend packages that were never published. Attackers can register those names and
              wait. PhantomGate finds the names first, watches for anyone claiming them, and stops them before{" "}
              <code className="border border-border-strong bg-surface-1 px-1.5 py-0.5 font-mono text-[15px] text-text">install</code>{" "}
              runs.
            </p>
            <div className="rise rise-4 mt-9 max-w-xl">
              <p className="label mb-2">Check a name before you install it</p>
              <SearchBox large />
              <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px] text-muted">
                <span className="label">Try</span>
                {EXAMPLES.map((e) => (
                  <Link
                    key={e.href}
                    href={e.href}
                    className="border border-ink bg-surface-1 px-2 py-0.5 font-mono text-[12px] text-text transition-colors hover:bg-signal hover:text-on-signal"
                  >
                    {e.label}
                  </Link>
                ))}
                <span aria-hidden="true">/</span>
                <Link href="/check" className="link text-text">
                  check a whole file
                </Link>
              </p>
              <div className="mt-6">
                <p className="label mb-2">Or gate installs in your terminal</p>
                <div data-theme="dark" className="flex items-center gap-3 border-[1.5px] border-[#16140f] bg-[#16140f] py-2.5 pl-4 pr-3 font-mono text-[12.5px] text-text">
                  <code className="min-w-0 flex-1">
                    <span className="text-muted select-none">$ </span>
                    {/* Break only after a slash, never inside a word. */}
                    {CLI_INSTALL.split("/").map((part, i, all) => (
                      <span key={i}>
                        {part}
                        {i < all.length - 1 && (
                          <>
                            /<wbr />
                          </>
                        )}
                      </span>
                    ))}
                  </code>
                  <CopyButton text={CLI_INSTALL} className="shrink-0 text-muted" />
                </div>
              </div>
            </div>
          </div>
          <div className="rise rise-3">
            <HeroDemo />
          </div>
        </div>

        {/* Where it works: only the integrations that exist (CLI README, action.yml). */}
        <div className="border-t-[1.5px] border-ink bg-surface-1">
          <ul className="mx-auto grid max-w-[1200px] grid-cols-2 sm:grid-cols-4">
            {WORKS_WITH.map(({ Icon, label, note }, i) => (
              <li
                key={label}
                className={`flex items-center gap-3 px-6 py-5 ${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t sm:border-t-0" : ""} ${i === 2 ? "sm:border-l" : ""} border-border-strong`}
              >
                <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                <span className="leading-5">
                  <span className="display block text-[18px] uppercase tracking-[0.03em]">{label}</span>
                  <span className="text-[12px] text-muted">{note}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <nav aria-label="Story" className="border-t border-border-strong">
          <ol className="mx-auto grid max-w-[1200px] grid-cols-2 sm:grid-cols-4">
            {CHAPTERS.map((c, i) => (
              <li key={c.id} className={`${i % 2 ? "border-l" : ""} ${i > 1 ? "border-t sm:border-t-0" : ""} ${i === 2 ? "sm:border-l" : ""} border-border-strong`}>
                <a href={`#${c.id}`} className="group flex items-baseline gap-3 px-6 py-3 transition-colors hover:bg-signal hover:text-on-signal">
                  <span className="font-mono text-[12px] tabular text-muted group-hover:text-on-signal">0{i + 1}</span>
                  <span className="text-[13px] font-medium uppercase tracking-[0.08em]">{c.label}</span>
                  <ArrowDown size={13} aria-hidden="true" className="ml-auto opacity-50" />
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </section>

      {/* 01 — the slip */}
      <Chapter
        id="slip"
        n="01"
        kicker="The slip"
        title="Language models invent package names, and they say them with confidence."
        lede={
          <>
            Spracklen et al. generated 576,000 code samples with 16 models and showed that these{" "}
            <em className="text-text">package hallucinations</em> are a new kind of package-confusion attack (
            <a className="link" href="https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen">
              USENIX Security 2025
            </a>
            ). We wanted to see it for ourselves, so we ran 60 coding prompts through three small local models.
          </>
        }
      >
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <Figure
            value={percent(MEASURED.missing, MEASURED.mentions)}
            label="of package mentions did not exist"
            note={`${MEASURED.missing} of ${number(MEASURED.mentions)} mentions in ${MEASURED.responses} responses`}
          />
          <Figure
            value={percent(MEASURED.node.missing, MEASURED.node.mentions)}
            label="on Node.js prompts"
            note={`vs ${percent(MEASURED.python.missing, MEASURED.python.mentions)} on Python — about double, for every model`}
          />
          <Figure value={String(MEASURED.candidates)} label="distinct invented names" note="49 npm · 26 PyPI" />
          <Figure
            value={`${MEASURED.singleModel}/${MEASURED.candidates}`}
            label="came from one model only"
            note="Models share the niche tasks, not the names"
          />
        </div>
        <div className="mt-10">
          <ModelChart />
        </div>
        <p className="mt-8 max-w-2xl text-[13px] leading-5 text-muted">
          Three 3–4B quantised models, 3 samples per prompt, checked on 17 Dec 2026. These rates describe that setup only and
          should not be compared with figures for larger hosted models.{" "}
          <a className="link" href={RESULTS_URL}>
            Method and limits
          </a>
        </p>
      </Chapter>

      {/* 02 — the trap, and the gate */}
      <Chapter
        id="trap"
        n="02"
        kicker="The trap — and the gate"
        title="An invented name is an empty house with the door open."
        lede="The attack needs no exploit and no stolen password: only patience and a registry account. PhantomGate puts a check under every link of the chain."
      >
        <ScrollStory />
      </Chapter>

      {/* 03 — the proof */}
      <Chapter
        id="proof"
        n="03"
        kicker="The proof"
        title="It is running right now."
        lede="Every invented name from the harvest is checked against PyPI and npm around the clock. These counts are live from the database; the names themselves stay private."
      >
        {p && stats ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat value={number(p.total)} label="Invented names found" note={`${p.npm} npm · ${p.pypi} PyPI`} />
            <Stat value={number(p.refused)} label="Registries would refuse" note="Held scopes, stdlib or too-similar names" />
            <Stat
              value={number(p.watched)}
              label="Being watched"
              note={stats.watch.last ? <>Last checked <Time iso={stats.watch.last.finished_at} /></> : "Not checked yet"}
            />
            <Stat value={number(p.registered)} label="Registered so far" note="By anyone, since harvesting" />
          </div>
        ) : (
          <ServiceDown />
        )}

        <div className="mt-10 flex flex-wrap items-end gap-4">
          <h3 className="display text-[24px] uppercase">Latest alerts</h3>
          <LiveIndicator label="Watching PyPI and npm" />
          <Link href="/feed" className="ml-auto inline-flex items-center gap-1 text-[14px] link">
            Open the live feed <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-4">
          {!alerts ? (
            <ServiceDown />
          ) : alerts.length === 0 ? (
            <EmptyState title="Quiet so far — which is the good outcome">
              None of the watched names has been registered, and no analysed package has been blocked. If that changes, the
              alert appears here within the hour.
            </EmptyState>
          ) : (
            <ul className="panel overflow-hidden">
              {alerts.map((a) => (
                <AlertRow key={a.id} alert={a} />
              ))}
            </ul>
          )}
        </div>
      </Chapter>

      {/* 04 — your move */}
      <Chapter
        id="tour"
        n="04"
        kicker="Your move"
        title="Put the gate where installs happen."
        lede="Check a name before you paste it, gate installs in your terminal, fail pull requests that add a dependency that should not exist, and watch it all live."
      >
        <ProductTour />
      </Chapter>

      {/* Epilogue: the gate */}
      <section className="reveal mx-auto max-w-[1200px] px-6 pt-32">
        <div className="sheet overflow-hidden">
          <div className="hazard h-3" aria-hidden="true" />
          <div className="grid gap-10 px-6 py-12 sm:px-10 lg:grid-cols-[1.1fr_1fr] lg:items-center">
            <div>
              <p className="label">Before you press enter</p>
              <h2 className="display mt-3 text-[44px] uppercase leading-[0.92] sm:text-[60px]">
                Got a name from an AI? Check it first.
              </h2>
              <p className="mt-4 max-w-md text-muted">
                It takes a second and needs no account. Got a whole file?{" "}
                <Link href="/check" className="link text-text">
                  Check all of it
                </Link>
                .
              </p>
            </div>
            <div>
              <p className="label mb-2">Check a name before you install it</p>
              <SearchBox large />
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <span className="label w-full">The four verdicts</span>
                <Stamp level="safe" />
                <Stamp level="caution" />
                <Stamp level="block" />
                <Stamp level="phantom" />
              </div>
            </div>
          </div>
          <div className="hazard h-3" aria-hidden="true" />
        </div>
      </section>
    </>
  );
}

