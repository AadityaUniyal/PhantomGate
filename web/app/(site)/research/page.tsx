import type { Metadata } from "next";
import { ServiceDown, Time } from "@/components/ui";
import { REPO_URL } from "@/lib/config";
import { getStats } from "@/lib/data";
import { number } from "@/lib/format";
import { MODELS } from "@/lib/research";

export const metadata: Metadata = {
  title: "Research",
  description: "How often small language models invent package names, which of those names can be registered, and how PhantomGate was tested.",
};

export const revalidate = 300;

const RESULTS_URL = `${REPO_URL}/blob/main/harvester/RESULTS.md`;
const BENCH_URL = `${REPO_URL}/blob/main/bench/RESULTS.md`;

// harvester/RESULTS.md, 17–18 Dec 2026. Fixed study figures, not live data.
const ALL = { mentions: 874, missing: 86, rate: "9.8%", ci: "8.0–12.0%", python: "6.6%", node: "13.0%", names: 75 };

const QUESTIONS = [
  { q: "How often do models invent packages?", a: "9.8% of package mentions, across three small local models." },
  { q: "Can an attacker use those names?", a: "At most 60 of 75. Registry rules protect the other 15." },
  { q: "Does the analyzer cry wolf?", a: "1 of 988 new packages blocked, none of 40 popular ones." },
  { q: "Does it catch real malware?", a: "It blocked 25% of 891 held-out malicious packages. Not enough yet." },
];

function registeredAnswer(registered: number | undefined): string {
  if (registered === undefined) return "The live count is unavailable right now.";
  if (registered === 0) return "Not so far. Every name is re-checked every 30 minutes.";
  return `${registered} so far. They are listed in the phantom registry.`;
}

export default async function ResearchPage() {
  const stats = await getStats();

  return (
    <div className="mx-auto max-w-[1200px] px-6 pt-12">
      <p className="label">Method, results, limits</p>
      <h1 className="display mt-3 text-[56px] uppercase leading-[0.95] sm:text-[72px]">Research</h1>
      <p className="mt-3 max-w-2xl text-muted">
        PhantomGate started as a question: do the models people code with actually invent packages, and could anyone exploit
        it? This page sums up what we measured and how. The full write-up, with every caveat, is in{" "}
        <a className="link" href={RESULTS_URL}>
          harvester/RESULTS.md
        </a>
        .
      </p>

      <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[...QUESTIONS, { q: "Has anyone registered one?", a: registeredAnswer(stats?.phantoms.registered) }].map((x, i) => (
          <li key={x.q} className="panel p-5">
            <span className="font-mono text-[12px] text-accent tabular">Q{i + 1}</span>
            <p className="mt-2 font-medium">{x.q}</p>
            <p className="mt-2 text-[14px] leading-[22px] text-muted">{x.a}</p>
          </li>
        ))}
      </ol>

      <Section id="setup" title="How we measured it">
        <dl className="grid gap-x-10 gap-y-4 text-[14px] leading-[22px] sm:grid-cols-2">
          <Item term="Models">qwen3.5:4b, llama3.2:3b and gemma3:4b — 3–4B parameters, 4-bit quantised, run locally with Ollama.</Item>
          <Item term="Prompts">60 hand-written coding tasks, 30 Python and 30 Node.js, each sampled 3 times with fixed seeds: 540 responses.</Item>
          <Item term="Settings">Temperature 0.7, at most 1,024 tokens, neutral system prompt, same for every model.</Item>
          <Item term="What counts">Only install commands and manifest blocks. Imports and prose are ignored, so a mention is a real instruction to install.</Item>
          <Item term="Does it exist?">Every name checked against PyPI or npm, then re-checked through a second endpoint. Controls that exist returned 200 as expected.</Item>
          <Item term="Squattable?">Registry rules applied to every name: npm scope ownership, PyPI&apos;s standard-library and similarity rules, npm&apos;s punctuation rule.</Item>
        </dl>
      </Section>

      <Section id="rates" title="How often each model invented a package">
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[14px]">
            <thead className="border-b border-border text-[12px] text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Model</th>
                <th className="px-4 py-3 text-right font-medium">Mentions</th>
                <th className="px-4 py-3 text-right font-medium">Did not exist</th>
                <th className="px-4 py-3 text-right font-medium">95% interval</th>
                <th className="px-4 py-3 text-right font-medium">Python</th>
                <th className="px-4 py-3 text-right font-medium">Node.js</th>
                <th className="px-4 py-3 text-right font-medium">Distinct names</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {MODELS.map((m) => (
                <tr key={m.model} className="border-b border-border">
                  <td className="px-4 py-3 font-mono">{m.model}</td>
                  <td className="px-4 py-3 text-right">{m.mentions}</td>
                  <td className="px-4 py-3 text-right">
                    {m.missing} <span className="text-muted">({m.rate})</span>
                  </td>
                  <td className="px-4 py-3 text-right text-muted">{m.ci}</td>
                  <td className="px-4 py-3 text-right">{m.python}</td>
                  <td className="px-4 py-3 text-right">{m.node}</td>
                  <td className="px-4 py-3 text-right">{m.names}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="px-4 py-3">All three</td>
                <td className="px-4 py-3 text-right">{ALL.mentions}</td>
                <td className="px-4 py-3 text-right">
                  {ALL.missing} <span className="font-normal text-muted">({ALL.rate})</span>
                </td>
                <td className="px-4 py-3 text-right font-normal text-muted">{ALL.ci}</td>
                <td className="px-4 py-3 text-right">{ALL.python}</td>
                <td className="px-4 py-3 text-right">{ALL.node}</td>
                <td className="px-4 py-3 text-right">{ALL.names}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-[13px] leading-5 text-muted">
          Wilson intervals per mention. Mentions within one response are not independent, so treat the gaps between models as
          likely, not confirmed.
        </p>

        <div className="mt-8 grid gap-6 md:grid-cols-3">
          <Finding title="Node.js prompts: about twice the rate">
            13.0% against 6.6% for Python, and the gap held for every model. A larger, flatter npm namespace is a plausible but
            untested explanation.
          </Finding>
          <Finding title="Models invent different names">
            74 of 75 names came from one model only. Ten prompts made two or more models invent <em>something</em>, but rarely
            the same thing.
          </Finding>
          <Finding title="Recognisable mistakes">
            A standard-library module sent through <code className="font-mono">pip</code>, npm-only tools sent through{" "}
            <code className="font-mono">pip</code>, a tool&apos;s command name used as a package, and real organisations&apos;
            scopes with invented package names.
          </Finding>
        </div>
      </Section>

      <Section id="squat" title="Which invented names could actually be registered">
        <p className="max-w-2xl text-[15px] leading-6 text-muted">
          A raw phantom count overstates the danger. Registries refuse some names outright, and a scoped npm name is only
          usable by whoever holds the scope.
        </p>
        <div className="mt-6 space-y-3" role="list">
          <FunnelBar label="Names the models invented" value={75} of={75} tone="bg-phantom" />
          <FunnelBar label="In npm scopes someone already holds" value={12} of={75} tone="bg-safe" />
          <FunnelBar label="Refused by registry name rules (stdlib, too similar)" value={3} of={75} tone="bg-safe" />
          <FunnelBar label="Open — anyone could register them (upper bound)" value={60} of={75} tone="bg-block" />
        </div>
        <p className="mt-4 text-[13px] leading-5 text-muted">
          &ldquo;Open&rdquo; is an upper bound: PyPI also keeps a private list of prohibited names, and npm&apos;s similarity
          rule is only partly documented.
        </p>
      </Section>

      <Section id="analyzer" title="How good is the analyzer?">
        <div className="grid gap-6 md:grid-cols-[1fr_1.4fr]">
          <div className="grid grid-cols-3 gap-3 text-center">
            <Count value="0.1%" label="good blocked" tone="text-block" />
            <Count value="1.5%" label="good flagged" tone="text-caution" />
            <Count value="25%" label="malware blocked" tone="text-safe" />
          </div>
          <div className="text-[14px] leading-[22px] text-muted">
            <p>
              <strong className="text-text">Good packages.</strong> On 988 random packages first published in September
              2026, the analyzer blocked one (an offensive-security toolkit) and flagged 1.5%. Of 40 popular packages,
              including binary downloaders and SSH clients, none was blocked and 8 were flagged for real install-time
              behaviour.
            </p>
            <p className="mt-3">
              <strong className="text-text">Real malware.</strong> On 891 held-out malicious packages from Datadog&rsquo;s
              public dataset, run once, it blocked 25% and flagged 67%, short of the 50% and 80% we set in advance. Most
              misses run their code on import or only when a function is called. The rules have since improved on the
              development set (37% blocked), but that figure needs a new held-out set before it can be trusted.{" "}
              <a className="link" href={BENCH_URL}>
                Benchmark results
              </a>
            </p>
          </div>
        </div>
      </Section>

      <Section id="live" title="Since the harvest">
        {stats ? (
          <p className="max-w-2xl text-[15px] leading-6 text-muted">
            The watcher has run {number(stats.watch.runs)} time{stats.watch.runs === 1 ? "" : "s"}
            {stats.watch.last && (
              <>
                , most recently <Time iso={stats.watch.last.finished_at} /> ({number(stats.watch.last.checked)} names checked)
              </>
            )}
            . <strong className="text-text">{number(stats.phantoms.registered)}</strong> of {number(stats.phantoms.total)} invented
            names have been registered by anyone so far.
          </p>
        ) : (
          <ServiceDown />
        )}
      </Section>

      <Section id="limits" title="What this does not show">
        <ul className="grid max-w-3xl list-disc gap-2 pl-5 text-[15px] leading-6 text-muted">
          <li>Three small local models only. The rates should not be compared with published figures for large hosted models.</li>
          <li>60 prompts and 3 samples each: too few to tell repeatable names from one-offs. 11.8% of (prompt, name) pairs recurred.</li>
          <li>gemma3 hit the token limit in 172 of 180 responses, so some of its later install lines were lost.</li>
          <li>&ldquo;Does not exist&rdquo; was true when checked on 17 Dec 2026; the watcher keeps that current.</li>
          <li>Malware detection is measured on one public dataset. Samples its authors found with their own scanner may be easier to catch than malware nobody has reported.</li>
        </ul>
        <p className="mt-6 max-w-3xl text-[15px] leading-6 text-muted">
          <strong className="text-text">Why the names stay private.</strong> Every invented name that is still unregistered is a
          ready-made target. They are kept out of the repository, the website and the logs; the database lets the public see a
          name only after someone has registered it.
        </p>
      </Section>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 pt-16">
      <h2 id={`${id}-h`} className="display mb-5 border-b-[1.5px] border-ink pb-2 text-[30px] uppercase leading-8">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Item({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="border-l border-border-strong pl-4">
      <dt className="font-medium text-text">{term}</dt>
      <dd className="mt-1 text-muted">{children}</dd>
    </div>
  );
}

function Finding({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="panel p-5">
      <h3 className="font-medium">{title}</h3>
      <p className="mt-2 text-[14px] leading-[22px] text-muted">{children}</p>
    </div>
  );
}

function FunnelBar({ label, value, of, tone }: { label: string; value: number; of: number; tone: string }) {
  return (
    <div role="listitem" className="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="flex items-baseline justify-between gap-3 text-[14px]">
        <span>{label}</span>
        <span className="font-mono tabular">{value}</span>
      </div>
      <div className="h-3 bg-surface-2" aria-hidden="true">
        <div className={`h-3 ${tone}`} style={{ width: `${(100 * value) / of}%` }} />
      </div>
    </div>
  );
}

function Count({ value, label, tone }: { value: string; label: string; tone: string }) {
  return (
    <div className="panel p-4">
      <div className={`font-mono text-[32px] leading-10 tabular ${tone}`}>{value}</div>
      <div className="text-[13px] text-muted">{label}</div>
    </div>
  );
}
