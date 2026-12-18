import Link from "next/link";
import { ArrowDown, ArrowRight } from "lucide-react";
import { AlertRow } from "@/components/alerts";
import { HeroDemo } from "@/components/hero-demo";
import { SearchBox } from "@/components/search-box";
import { ScrollStory } from "@/components/scroll-story";
import { Chapter, Figure } from "@/components/story";
import { EmptyState, LiveIndicator, ServiceDown, Stat, Terminal, Time } from "@/components/ui";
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

const CHAPTERS = [
  { id: "slip", label: "The slip" },
  { id: "trap", label: "The trap" },
  { id: "proof", label: "The proof" },
  { id: "use", label: "Your move" },
];

export default async function Home() {
  const [stats, alerts] = await Promise.all([getStats(), getAlerts(5)]);
  const p = stats?.phantoms;

  return (
    <>
      {/* Prologue */}
      <section className="dot-grid border-b border-border">
        <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-6 pb-16 pt-20 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <p className="font-serif text-[20px] italic leading-7 text-accent">Your AI suggested a package.</p>
            <h1 className="mt-3 text-[44px] font-semibold leading-[52px] sm:text-[56px] sm:leading-[62px]">
              Does it exist — and should it?
            </h1>
            <p className="mt-5 max-w-xl text-[18px] leading-7 text-muted">
              AI assistants sometimes recommend packages that were never published. Attackers can register those names and
              wait. PhantomGate finds the names first, watches for anyone claiming them, and stops them before{" "}
              <code className="font-mono text-text">install</code> runs.
            </p>
            <div className="mt-8">
              <SearchBox large />
              <p className="mt-2 text-[13px] text-muted">
                Look up one package, or{" "}
                <Link href="/check" className="text-accent hover:underline">
                  check a whole requirements.txt or package.json
                </Link>
                .
              </p>
            </div>
          </div>
          <HeroDemo />
        </div>
        <nav aria-label="Story" className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-2 px-6 pb-6 text-[13px] text-muted">
          <ArrowDown size={14} strokeWidth={1.5} aria-hidden="true" />
          {CHAPTERS.map((c, i) => (
            <a key={c.id} href={`#${c.id}`} className="hover:text-text">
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
        id="use"
        n="04"
        kicker="Your move"
        title="Put the gate where installs happen."
        lede="Check a name before you paste it, gate installs in your terminal, and fail pull requests that add a dependency that should not exist."
      >
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="mb-3 text-[15px] font-semibold">In your terminal</h3>
            <Terminal title="terminal">
              <span className="text-muted"># build from source (Go 1.24+)</span>{"\n"}
              <span className="text-muted">$ </span>git clone https://github.com/AadityaUniyal/PhantomGate{"\n"}
              <span className="text-muted">$ </span>cd PhantomGate/cli && go build -o bin/ ./cmd/phantomgate{"\n\n"}
              <span className="text-muted">$ </span>./bin/phantomgate check pypi:requests npm:@types/node{"\n"}
              <span className="text-muted">$ </span>./bin/phantomgate scan ../requirements.txt
            </Terminal>
          </div>
          <div>
            <h3 className="mb-3 text-[15px] font-semibold">On every pull request</h3>
            <Terminal title=".github/workflows/dependencies.yml">
              on: pull_request{"\n"}
              permissions:{"\n"}
              {"  "}contents: read{"\n"}
              jobs:{"\n"}
              {"  "}phantomgate:{"\n"}
              {"    "}runs-on: ubuntu-latest{"\n"}
              {"    "}steps:{"\n"}
              {"      "}- uses: actions/checkout@v4{"\n"}
              {"      "}- uses: AadityaUniyal/PhantomGate@<span className="text-accent">&lt;commit-sha&gt;</span>
            </Terminal>
          </div>
        </div>
      </Chapter>

      {/* Epilogue */}
      <section className="reveal mx-auto max-w-[1200px] px-6 pt-28">
        <div className="panel dot-grid flex flex-col items-start gap-6 p-8 sm:p-10 lg:flex-row lg:items-center">
          <div className="flex-1">
            <h2 className="text-[28px] font-semibold leading-9">Got a name from an AI? Check it before you install it.</h2>
            <p className="mt-2 text-muted">
              It takes a second and needs no account. Got a whole file?{" "}
              <Link href="/check" className="text-accent hover:underline">
                Check all of it
              </Link>
              .
            </p>
          </div>
          <div className="w-full lg:w-auto lg:min-w-[420px]">
            <SearchBox large />
          </div>
        </div>
      </section>
    </>
  );
}
