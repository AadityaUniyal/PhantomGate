import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AlertRow } from "@/components/alerts";
import { SearchBox } from "@/components/search-box";
import { EmptyState, Kicker, LiveIndicator, ServiceDown, Stat, Terminal, Time } from "@/components/ui";
import { REPO_URL } from "@/lib/config";
import { getAlerts, getStats } from "@/lib/data";
import { number, percent } from "@/lib/format";

export const revalidate = 60;

// Measured by the harvester on 17 Dec 2026 (harvester/RESULTS.md). These describe three small
// local models and are not live: the live counts below come from the database.
const MEASURED = { mentions: 874, missing: 86, responses: 540 };

const STEPS = [
  {
    name: "Predict",
    status: "Built",
    body: "Runs coding prompts through AI models and records every package they tell you to install that does not exist.",
  },
  {
    name: "Watch",
    status: "Built",
    body: "Checks PyPI and npm every 30 minutes for anyone registering one of those names, and raises an alert when they do.",
  },
  {
    name: "Analyze",
    status: "Static analysis built · sandbox planned",
    body: "Reads the newly registered package without running it, looking for code that steals credentials or phones home at install.",
  },
  {
    name: "Enforce",
    status: "CLI and GitHub Action built · proxy and MCP planned",
    body: "Stops the install where it happens: in your terminal, in CI on every pull request, and in the agent itself.",
  },
];

export default async function Home() {
  const [stats, alerts] = await Promise.all([getStats(), getAlerts(5)]);
  const p = stats?.phantoms;

  return (
    <>
      <section className="dot-grid border-b border-border">
        <div className="mx-auto grid max-w-[1200px] items-center gap-12 px-6 py-20 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <Kicker>Your AI suggested a package.</Kicker>
            <h1 className="mt-3 text-[48px] font-semibold leading-[56px] sm:text-[56px] sm:leading-[62px]">
              Does it exist — and should it?
            </h1>
            <p className="mt-5 max-w-xl text-[18px] leading-7 text-muted">
              PhantomGate stops hallucinated and weaponised dependencies before <code className="font-mono text-text">install</code> runs.
            </p>
            <div className="mt-8">
              <SearchBox large />
              <p className="mt-2 text-[13px] text-muted">Look up any PyPI or npm package.</p>
            </div>
          </div>
          <Terminal title="phantomgate scan — real output">
            <span className="text-muted">$ </span>phantomgate scan requirements.txt{"\n"}
            <span className="font-semibold">PhantomGate scan</span>  1 manifest · 2 packages{"\n"}
            {"  "}<span className="text-safe">✓ 1 safe</span>   <span className="text-phantom">◌ 1 phantom</span>{"\n\n"}
            <span className="font-semibold text-phantom">◌ PHANTOM  pypi:phantomgate-selftest-unregistered</span>
            <span className="text-muted">  risk 100/100</span>{"\n"}
            <span className="text-muted">  requirements.txt:3 · direct</span>{"\n"}
            {"  "}+ No package with this name exists on PyPI. It may be{"\n"}
            {"    "}an AI hallucination — do not install a lookalike.{"\n\n"}
            <span className="text-muted">$ echo $?</span>{"\n"}1
          </Terminal>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-6 pt-20" aria-labelledby="problem-h">
        <Kicker>The problem</Kicker>
        <h2 id="problem-h" className="mt-2 max-w-3xl text-[36px] font-semibold leading-[44px]">
          AI assistants invent package names. Attackers can register them.
        </h2>
        <div className="mt-6 grid gap-10 lg:grid-cols-2">
          <div className="space-y-4 text-muted">
            <p>
              Spracklen et al. generated 576,000 code samples with 16 language models and showed that these{" "}
              <em className="text-text">package hallucinations</em> form a new kind of package-confusion attack: if a model
              keeps suggesting a name that does not exist, someone can publish malware under it and wait (
              <a className="text-accent underline" href="https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen">
                USENIX Security 2025
              </a>
              ).
            </p>
            <p>
              We measured it ourselves on three small local models: {number(MEASURED.missing)} of {number(MEASURED.mentions)}{" "}
              package mentions ({percent(MEASURED.missing, MEASURED.mentions)}) across {number(MEASURED.responses)} responses
              named packages that did not exist. These figures describe that setup only (
              <a className="text-accent underline" href={`${REPO_URL}/blob/main/harvester/RESULTS.md`}>
                method and limits
              </a>
              ).
            </p>
          </div>
          {p ? (
            <div className="grid grid-cols-2 gap-4">
              <Stat value={number(p.total)} label="Invented names found" note={`${p.npm} npm · ${p.pypi} PyPI`} />
              <Stat value={number(p.refused)} label="Registries refuse" note="Held scopes, stdlib or too-similar names" />
              <Stat value={number(p.watched)} label="Being watched" note={stats.watch.last ? <>Checked <Time iso={stats.watch.last.finished_at} /></> : "Not checked yet"} />
              <Stat value={number(p.registered)} label="Registered so far" note="By anyone, since harvesting" />
            </div>
          ) : (
            <ServiceDown />
          )}
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-6 pt-20" aria-labelledby="how-h">
        <Kicker>How it works</Kicker>
        <h2 id="how-h" className="mt-2 text-[36px] font-semibold leading-[44px]">
          Predict · Watch · Analyze · Enforce
        </h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.name} className="panel p-5">
              <div className="font-mono text-[13px] text-muted tabular">0{i + 1}</div>
              <h3 className="mt-2 text-[18px] font-semibold">{s.name}</h3>
              <p className="mt-2 text-[14px] leading-[22px] text-muted">{s.body}</p>
              <p className="mt-3 text-[12px] leading-4 text-accent">{s.status}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-[1200px] px-6 pt-20" aria-labelledby="feed-h">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <Kicker>Live</Kicker>
            <h2 id="feed-h" className="mt-2 text-[36px] font-semibold leading-[44px]">Latest alerts</h2>
          </div>
          <LiveIndicator label="Watching PyPI and npm" />
          <Link href="/feed" className="ml-auto inline-flex items-center gap-1 text-[14px] text-accent hover:underline">
            Full feed <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>
        <div className="mt-6">
          {!alerts ? (
            <ServiceDown />
          ) : alerts.length === 0 ? (
            <EmptyState title="No alerts yet">
              None of the watched names has been registered, and no analysed package has been blocked. When that changes it
              shows up here within the hour.
            </EmptyState>
          ) : (
            <ul className="panel overflow-hidden">
              {alerts.map((a) => (
                <AlertRow key={a.id} alert={a} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <section id="use" className="mx-auto max-w-[1200px] scroll-mt-20 px-6 pt-20" aria-labelledby="use-h">
        <Kicker>Use it</Kicker>
        <h2 id="use-h" className="mt-2 text-[36px] font-semibold leading-[44px]">In your terminal and in CI</h2>
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="mb-3 text-[15px] font-semibold">CLI</h3>
            <Terminal title="terminal">
              <span className="text-muted"># build from source (Go 1.24+)</span>{"\n"}
              <span className="text-muted">$ </span>git clone https://github.com/AadityaUniyal/PhantomGate{"\n"}
              <span className="text-muted">$ </span>cd PhantomGate/cli && go build -o bin/ ./cmd/phantomgate{"\n\n"}
              <span className="text-muted">$ </span>./bin/phantomgate check pypi:requests npm:@types/node{"\n"}
              <span className="text-muted">$ </span>./bin/phantomgate scan ../requirements.txt
            </Terminal>
          </div>
          <div>
            <h3 className="mb-3 text-[15px] font-semibold">GitHub Action — checks what each pull request adds</h3>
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
      </section>
    </>
  );
}
