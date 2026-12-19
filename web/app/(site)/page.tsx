import Link from "next/link";
import { ArrowDown, ArrowRight, GitPullRequest, Package, SquareTerminal, Boxes } from "lucide-react";
import { AlertRow } from "@/components/alerts";
import { HeroDemo } from "@/components/hero-demo";
import { SearchBox } from "@/components/search-box";
import { ModelChart } from "@/components/model-chart";
import { ProductTour } from "@/components/product-tour";
import { ScrollStory } from "@/components/scroll-story";
import { Chapter, Figure } from "@/components/story";
import { EmptyState, LiveIndicator, ServiceDown, Stat, Time } from "@/components/ui";
import { REPO_URL } from "@/lib/config";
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
      <section className="aurora grain -mt-[68px] overflow-hidden pt-[68px]">
        <div className="dot-grid dot-fade pointer-events-none absolute inset-0 -z-10" aria-hidden="true" />
        <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-6 pb-14 pt-16 sm:pt-24 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <Link
              href="/feed"
              className="rise inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface-1/70 py-1 pl-2 pr-3 text-[13px] text-muted backdrop-blur transition-colors hover:border-accent/60 hover:text-text"
            >
              <LiveIndicator label="" />
              Watching PyPI and npm every 30 minutes
              <ArrowRight size={13} aria-hidden="true" />
            </Link>
            <p className="rise rise-1 mt-7 font-serif text-[22px] italic leading-7 text-muted">Your AI suggested a package.</p>
            <h1 className="rise rise-2 mt-3 text-[48px] font-semibold leading-[52px] tracking-[-0.035em] sm:text-[68px] sm:leading-[70px]">
              Does it{" "}
              <span className="ghost-text pr-1 font-serif text-[1.12em] font-normal italic tracking-normal">exist</span> —
              <br className="hidden sm:block" /> and should it?
            </h1>
            <p className="rise rise-3 mt-6 max-w-xl text-[18px] leading-7 text-muted">
              AI assistants sometimes recommend packages that were never published. Attackers can register those names and
              wait. PhantomGate finds the names first, watches for anyone claiming them, and stops them before{" "}
              <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[15px] text-text">install</code> runs.
            </p>
            <div className="rise rise-4 mt-9">
              <SearchBox large />
              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[13px] text-muted">
                Try
                {EXAMPLES.map((e) => (
                  <Link
                    key={e.href}
                    href={e.href}
                    className="rounded-md border border-border bg-surface-1/60 px-2 py-0.5 font-mono text-[12px] text-text/90 transition-colors hover:border-accent/60"
                  >
                    {e.label}
                  </Link>
                ))}
                <span aria-hidden="true">·</span>
                <Link href="/check" className="text-accent hover:underline">
                  or check a whole file
                </Link>
              </p>
            </div>
          </div>
          <div className="rise rise-3 under-glow">
            <HeroDemo />
          </div>
        </div>

        {/* Where it works: only the integrations that exist (CLI README, action.yml). */}
        <div className="mx-auto max-w-[1200px] px-6 pb-10">
          <div className="beam" aria-hidden="true" />
          <ul className="grid grid-cols-2 gap-x-6 gap-y-4 pt-7 text-[14px] text-muted sm:grid-cols-4">
            {WORKS_WITH.map(({ Icon, label, note }) => (
              <li key={label} className="flex items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-surface-1/70 text-text" aria-hidden="true">
                  <Icon size={16} strokeWidth={1.5} />
                </span>
                <span className="leading-5">
                  <span className="block text-text">{label}</span>
                  <span className="text-[12px]">{note}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <nav
          aria-label="Story"
          className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-2 px-6 pb-8 text-[13px] text-muted"
        >
          <ArrowDown size={14} strokeWidth={1.5} aria-hidden="true" className="mr-1" />
          {CHAPTERS.map((c, i) => (
            <a
              key={c.id}
              href={`#${c.id}`}
              className="rounded-full border border-border bg-surface-1/50 px-3 py-1 transition-colors hover:border-accent/50 hover:text-text"
            >
              <span className="font-mono text-accent tabular">0{i + 1}</span> {c.label}
            </a>
          ))}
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
            <a className="text-accent underline" href="https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen">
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
          <a className="text-accent underline" href={RESULTS_URL}>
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
          <h3 className="text-[20px] font-semibold">Latest alerts</h3>
          <LiveIndicator label="Watching PyPI and npm" />
          <Link href="/feed" className="ml-auto inline-flex items-center gap-1 text-[14px] text-accent hover:underline">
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
        <div className="spectral aurora grain relative overflow-hidden px-6 py-16 text-center sm:px-12 sm:py-20">
          <Gate />
          <p className="relative font-serif text-[20px] italic text-accent">Before you press enter</p>
          <h2 className="relative mx-auto mt-3 max-w-2xl text-[34px] font-semibold leading-[42px] sm:text-[44px] sm:leading-[52px]">
            Got a name from an AI? <span className="text-muted">Check it before you install it.</span>
          </h2>
          <p className="relative mx-auto mt-4 max-w-md text-muted">
            It takes a second and needs no account. Got a whole file?{" "}
            <Link href="/check" className="text-accent hover:underline">
              Check all of it
            </Link>
            .
          </p>
          <div className="relative mx-auto mt-8 flex max-w-xl justify-center text-left">
            <SearchBox large />
          </div>
        </div>
      </section>
    </>
  );
}

/** Concentric dashed rings behind the closing call to action: the gate. */
function Gate() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 600 600"
      className="pointer-events-none absolute left-1/2 top-1/2 -z-0 w-[760px] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-60"
    >
      <g fill="none" stroke="var(--accent)">
        <circle cx="300" cy="300" r="290" strokeOpacity=".12" />
        <g className="spin-slower origin-center [transform-box:fill-box]">
          <circle cx="300" cy="300" r="230" strokeOpacity=".22" strokeDasharray="3 9" />
        </g>
        <circle cx="300" cy="300" r="170" strokeOpacity=".14" />
        <g className="spin-slow origin-center [transform-box:fill-box]">
          <circle cx="300" cy="300" r="115" strokeOpacity=".35" strokeDasharray="6 8" />
        </g>
      </g>
    </svg>
  );
}
