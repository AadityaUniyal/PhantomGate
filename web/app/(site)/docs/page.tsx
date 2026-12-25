import type { Metadata } from "next";
import Link from "next/link";
import { Terminal } from "@/components/ui";
import { VerdictBadge } from "@/components/verdict";
import { CLI_INSTALL, REPO_URL } from "@/lib/config";
import type { Level } from "@/lib/types";

export const metadata: Metadata = {
  title: "Docs",
  description: "Install and use the PhantomGate CLI and GitHub Action, and read what each verdict means.",
};

const TOC = [
  { id: "start", label: "Quick start" },
  { id: "commands", label: "Commands" },
  { id: "flags", label: "Flags" },
  { id: "verdicts", label: "Verdicts" },
  { id: "privacy", label: "How a check stays private" },
  { id: "scan", label: "What scan reads" },
  { id: "action", label: "GitHub Action" },
  { id: "api", label: "HTTP API" },
];

const API_CURL = `curl -s https://phantomgate.vercel.app/api/check \\
  -H 'Content-Type: application/json' \\
  -d '{"packages":[{"ecosystem":"pypi","name":"requests"},{"ecosystem":"npm","name":"esbuild"}]}'`;

const API_STATUS: [string, string][] = [
  ["analysed", "PhantomGate has a verdict: level (safe, caution, block, phantom) and score 0–100 are included."],
  ["exists", "Published on the registry but not analysed. Existing does not mean safe."],
  ["missing", "No package with this name exists on the registry: treat it as a phantom."],
  ["error", "The registry could not be reached in time. Nothing is known; retry."],
];

const FLAGS: [string, string, string][] = [
  ["--fail-on", "block", "Exit 1 if any verdict is at least this severe: caution < block < phantom. The default fails on block and phantom."],
  ["--fail-closed", "off", "Exit 3 when a registry cannot be reached, instead of warning."],
  ["--json", "off", "Machine-readable output."],
  ["--no-cache", "off", "Skip the local verdict cache."],
  ["--offline", "off", "Don't ask the PhantomGate service; score registry metadata only."],
  ["--timeout", "20s / 3m", "Overall timeout for check / scan; each package also has a 60 s limit."],
  ["--verbose", "off", "scan only: also list packages judged safe."],
  ["--format", "text", "scan only: text, json or github (annotations, job summary and step outputs)."],
  ["--baseline DIR", "none", "scan only: skip packages the same manifests under DIR already declare, so a pull request is judged on what it adds."],
];

const VERDICTS: { level: Level; when: string }[] = [
  { level: "safe", when: "Risk below 30. Nothing in the metadata or analysis stands out. Not a guarantee: a quiet package can still hide malicious code." },
  { level: "caution", when: "Risk 30–69. Signals worth a look before installing: a very new package, install scripts, a single maintainer, few downloads." },
  { level: "block", when: "Risk 70 or more, from analysis evidence such as install-time code that reads credentials. Metadata alone never blocks." },
  { level: "phantom", when: "The package does not exist. Risk 100 if anyone could register it, 60 if its npm scope is already held, 40 if the registry would refuse the name." },
  { level: "unknown", when: "The registry did not answer. Use --fail-closed to treat this as a failure." },
];

const ACTION_INPUTS: [string, string, string][] = [
  ["paths", ".", "Manifests or directories to scan, separated by spaces or new lines. Directories are not searched recursively."],
  ["working-directory", ".", "Directory to run the scan from, relative to the repository root."],
  ["fail-on", "block", "Lowest verdict that fails the check: caution, block (also fails on phantom) or phantom."],
  ["new-only", "true", "On pull requests, check only the dependencies the pull request adds."],
  ["base-ref", "", "Commit to compare against instead of the pull request's base."],
  ["fail-closed", "false", "Fail when a registry cannot be reached, instead of warning."],
];

export default function DocsPage() {
  return (
    <div className="mx-auto grid max-w-[1200px] gap-12 px-6 pt-12 lg:grid-cols-[200px_minmax(0,1fr)]">
      <aside className="hidden lg:block">
        <nav aria-label="On this page" className="sticky top-24 text-[14px]">
          <p className="mb-3 text-[12px] font-medium uppercase tracking-wide text-muted">On this page</p>
          <ul className="grid gap-2 border-l border-border">
            {TOC.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} className="-ml-px block border-l border-transparent pl-4 text-muted hover:border-ink hover:text-text">
                  {t.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <article className="min-w-0 max-w-3xl">
        <p className="label">Use it</p>
        <h1 className="display mt-3 text-[56px] uppercase leading-[0.95] sm:text-[72px]">Docs</h1>
        <p className="mt-3 text-muted">
          PhantomGate runs in three places: in the browser on the{" "}
          <Link href="/check" className="link">
            Check
          </Link>{" "}
          page, in your terminal as a CLI, and in CI as a GitHub Action. The CLI and the Action do the full check; the browser
          only checks existence.
        </p>

        <DocSection id="start" title="Quick start">
          <p>The CLI is a single Go binary. Install it with Go 1.24 or newer:</p>
          <Terminal title="terminal" copy={CLI_INSTALL}>
            <span className="text-muted">$ </span>{CLI_INSTALL}{"\n"}
            <span className="text-muted">$ </span>phantomgate check pypi:requests
          </Terminal>
          <p>
            It lands in <Code>$(go env GOPATH)/bin</Code>, which needs to be on your <Code>PATH</Code>. To build from a checkout
            instead: <Code>git clone {REPO_URL}</Code>, then <Code>go build -o bin/phantomgate ./cmd/phantomgate</Code> inside{" "}
            <Code>cli/</Code>.
          </p>
        </DocSection>

        <DocSection id="commands" title="Commands">
          <Terminal title="terminal">
            <span className="text-muted"># single names, e.g. what an AI assistant just suggested</span>{"\n"}
            phantomgate check pypi:requests npm:@types/node{"\n"}
            phantomgate check --json --fail-on caution npm:some-new-package{"\n\n"}
            <span className="text-muted"># every manifest in a project</span>{"\n"}
            phantomgate scan{"\n"}
            phantomgate scan requirements.txt web/package-lock.json{"\n\n"}
            <span className="text-muted"># the local verdict cache</span>{"\n"}
            phantomgate cache stats{"\n"}
            phantomgate cache clear
          </Terminal>
          <p>
            Exit codes: <Code>0</Code> allowed · <Code>1</Code> blocked by <Code>--fail-on</Code> · <Code>2</Code> usage error ·{" "}
            <Code>3</Code> registry unreachable with <Code>--fail-closed</Code>.
          </p>
        </DocSection>

        <DocSection id="flags" title="Flags">
          <RefTable head={["Flag", "Default", "Meaning"]} rows={FLAGS} />
        </DocSection>

        <DocSection id="verdicts" title="Verdicts">
          <p>Every result carries one of five verdicts, always shown with an icon and a word as well as a colour.</p>
          <ul className="panel divide-y divide-border">
            {VERDICTS.map((v) => (
              <li key={v.level} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-start sm:gap-4">
                <span className="w-28 shrink-0">
                  <VerdictBadge level={v.level} size="sm" />
                </span>
                <span className="text-[14px] leading-[22px] text-muted">{v.when}</span>
              </li>
            ))}
          </ul>
          <p>
            Each result also says where its verdict came from: <Code>(cached)</Code>, <Code>(PhantomGate analysis)</Code> or{" "}
            <Code>(registry metadata)</Code>.
          </p>
        </DocSection>

        <DocSection id="privacy" title="How a check stays private">
          <ol className="list-decimal space-y-2 pl-5">
            <li>
              <strong className="text-text">Local cache.</strong> Recent verdicts are answered on your machine.
            </li>
            <li>
              <strong className="text-text">PhantomGate service.</strong> The CLI sends only the ecosystem and the first 5 hex
              characters of <Code>sha256(&quot;ecosystem:normalized-name&quot;)</Code>. The service returns every verdict sharing that
              prefix and the CLI picks its match locally, so the service never learns which package you checked.
            </li>
            <li>
              <strong className="text-text">Registry metadata.</strong> With no stored verdict, the CLI scores public PyPI or npm
              metadata itself. A service outage never blocks a check.
            </li>
          </ol>
          <p>The CLI never downloads or runs package code.</p>
        </DocSection>

        <DocSection id="scan" title="What scan reads">
          <RefTable
            head={["File", "What is read"]}
            rows={[
              ["requirements*.txt, requirements*.in", "PEP 508 lines; follows -r includes; exact == pins kept as the version"],
              ["pyproject.toml", "PEP 621 dependencies and extras, PEP 735 groups, build-system requires, Poetry tables; packages that tool.uv.sources takes from elsewhere are not checked"],
              ["uv.lock, poetry.lock", "Every locked package with its exact version; packages from paths, Git, URLs or other indexes are not checked"],
              ["package.json", "dependencies, devDependencies, optionalDependencies, peerDependencies; aliases checked under the real name"],
              ["package-lock.json, npm-shrinkwrap.json", "Every installed package, including transitive ones, with its exact version"],
              ["yarn.lock (Yarn 1 and Yarn 2+), pnpm-lock.yaml (v5, v6, v9, 13.0)", "Every installed package with its exact version; Git, URL and local packages are not checked"],
            ]}
          />
          <p>
            Paths, editable installs, Git and URL dependencies are listed as not checked, never silently dropped. Not read yet:{" "}
            <Code>Pipfile</Code>, <Code>setup.py</Code>, <Code>bun.lock</Code>.
          </p>
        </DocSection>

        <DocSection id="action" title="GitHub Action">
          <p>
            Fails a pull request that adds a dependency that does not exist or is flagged, with an annotation on the manifest line
            that added it. Pin it to a commit SHA.
          </p>
          <Terminal title=".github/workflows/dependencies.yml">
            on: pull_request{"\n"}
            permissions:{"\n"}
            {"  "}contents: read{"\n"}
            jobs:{"\n"}
            {"  "}phantomgate:{"\n"}
            {"    "}runs-on: ubuntu-latest{"\n"}
            {"    "}steps:{"\n"}
            {"      "}- uses: actions/checkout@v4{"\n"}
            {"      "}- uses: AadityaUniyal/PhantomGate@<span className="text-accent">&lt;commit-sha&gt;</span>{"\n"}
            {"        "}with:{"\n"}
            {"          "}paths: requirements.txt web{"\n"}
            {"          "}fail-on: block
          </Terminal>
          <RefTable head={["Input", "Default", "Meaning"]} rows={ACTION_INPUTS} />
          <p>
            Outputs: <Code>checked</Code>, <Code>unchanged</Code>, <Code>caution</Code>, <Code>block</Code>, <Code>phantom</Code>,{" "}
            <Code>unknown</Code>.
          </p>
        </DocSection>

        <DocSection id="api" title="The check API">
          <p>
            The Check page calls a public endpoint you can call too. No key is needed. It checks existence and returns a
            stored verdict when there is one; unlike the CLI, it sends the names themselves, so use the CLI for names you
            would rather not share.
          </p>
          <Terminal title="POST /api/check" copy={API_CURL.replace(/\\\n\s*/g, " ")}>
            <span className="text-muted">$ </span>
            {API_CURL}
            {"\n\n"}
            <span className="text-muted">{'{ "results": [ { "ecosystem": "pypi", "name": "requests", "status": "analysed", "level": "safe", "score": 15 }, … ], "service": "ok" }'}</span>
          </Terminal>
          <RefTable head={["status", "Meaning"]} rows={API_STATUS} />
          <p>
            Limits: up to 50 packages and 32 KB per request, and 20 requests a minute per address (<Code>429</Code> with{" "}
            <Code>Retry-After</Code> beyond that; every response carries <Code>RateLimit-Remaining</Code>). A malformed body or
            an invalid name returns <Code>400</Code>. <Code>service: &quot;unavailable&quot;</Code> means the verdict
            database did not answer and the results are registry checks only.
          </p>
        </DocSection>

        <p className="mt-16 text-[14px] text-muted">
          More detail in the{" "}
          <a className="link" href={`${REPO_URL}/blob/main/cli/README.md`}>
            CLI README
          </a>{" "}
          and the{" "}
          <a className="link" href={`${REPO_URL}/blob/main/docs/DESIGN.md`}>
            design document
          </a>
          .
        </p>
      </article>
    </div>
  );
}

function DocSection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20 pt-12">
      <h2 id={`${id}-h`} className="display text-[28px] uppercase leading-8">
        <a href={`#${id}`} className="hover:underline">
          {title}
        </a>
      </h2>
      <div className="mt-4 space-y-4 text-[15px] leading-6 text-muted">{children}</div>
    </section>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-surface-2 px-1 py-px font-mono text-[13px] text-text">{children}</code>;
}

function RefTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full text-left text-[14px]">
        <thead className="border-b border-border text-[12px] text-muted">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-border last:border-b-0 align-top">
              {r.map((c, i) => (
                <td key={i} className={`px-4 py-2.5 ${i === 0 ? "whitespace-nowrap font-mono text-[13px] text-text" : i === r.length - 1 ? "text-muted" : "font-mono text-[13px] text-muted"}`}>
                  {c || "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
