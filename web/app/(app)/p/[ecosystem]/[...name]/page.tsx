import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, CircleCheck, ExternalLink } from "lucide-react";
import Link from "next/link";
import { LEVELS, RiskMeter, VerdictBadge } from "@/components/verdict";
import { EmptyState, EcosystemChip, ServiceDown, Terminal, Time } from "@/components/ui";
import { getPackage, registryExists, type RegistryLookup } from "@/lib/data";
import { absoluteTime, number } from "@/lib/format";
import { registryFacts, type RegistryFacts } from "@/lib/registry-facts";
import { ECOSYSTEM_LABEL, isEcosystem, isValidName, normalize, registryUrl, type Ecosystem } from "@/lib/names";
import type { PackageReport, Reason } from "@/lib/types";

type Params = Promise<{ ecosystem: string; name: string[] }>;

export const revalidate = 60;

async function resolve(params: Params): Promise<{ eco: Ecosystem; name: string }> {
  const { ecosystem, name } = await params;
  const full = name.map((s) => decodeURIComponent(s)).join("/");
  if (!isEcosystem(ecosystem) || !isValidName(ecosystem, full)) notFound();
  return { eco: ecosystem, name: full };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { eco, name } = await resolve(params);
  // Any valid name in the address renders a page, so search engines index only packages PhantomGate
  // knows. Otherwise a crawled link would turn the site into a public list of made-up names that a
  // squatter could register. getPackage is the same cached request the page makes.
  const known = await getPackage(eco, normalize(eco, name));
  return {
    title: `${name} (${ECOSYSTEM_LABEL[eco]})`,
    description: `PhantomGate report for the ${ECOSYSTEM_LABEL[eco]} package ${name}.`,
    ...(known ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function PackagePage({ params }: { params: Params }) {
  const { eco, name } = await resolve(params);
  const pkg = await getPackage(eco, normalize(eco, name));

  return (
    <div className="mx-auto max-w-[1200px] px-6 pt-8">
      <nav aria-label="Breadcrumb" className="mb-7">
        <ol className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[12px] text-muted">
          <li>
            <Link href="/packages" className="inline-flex items-center gap-1.5 underline-offset-4 hover:text-text hover:underline">
              <ArrowLeft size={13} strokeWidth={2} aria-hidden="true" />
              Packages
            </Link>
          </li>
          <li aria-hidden="true">/</li>
          <li>{ECOSYSTEM_LABEL[eco]}</li>
          <li aria-hidden="true">/</li>
          <li aria-current="page" className="min-w-0 break-all text-text">
            {name}
          </li>
        </ol>
      </nav>
      {pkg ? (
        <Report pkg={pkg} />
      ) : (
        <UnanalysedPage eco={eco} name={name} serviceDown={pkg === undefined} />
      )}
    </div>
  );
}

function Header({ eco, name, children }: { eco: Ecosystem; name: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <EcosystemChip ecosystem={eco} />
      <h1 className="min-w-0 break-all font-mono text-[30px] font-semibold leading-9 tracking-tight">{name}</h1>
      {children}
    </header>
  );
}

async function Report({ pkg }: { pkg: PackageReport }) {
  const v = pkg.verdict;
  // The stored row has what the analyzer recorded; the registry adds what a reader expects to see
  // next to a verdict (downloads, licence, source). Cached for an hour; a failure leaves the stored facts.
  const facts = await registryFacts(pkg.ecosystem, pkg.name).catch(() => undefined);
  const repo = facts?.repositoryUrl ?? pkg.repository_url;
  const downloads = facts?.weeklyDownloads ?? pkg.weekly_downloads;
  const phantom = pkg.phantom[0];
  const versions = [...pkg.versions].sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  const history = [...pkg.history].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return (
    <>
      <Header eco={pkg.ecosystem} name={pkg.name}>
        {v && <VerdictBadge level={v.level} size="lg" />}
        <a href={registryUrl(pkg.ecosystem, pkg.name)} className="ml-auto inline-flex items-center gap-1.5 text-[14px] text-muted hover:text-text">
          View on {ECOSYSTEM_LABEL[pkg.ecosystem]} <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
        </a>
      </Header>
      {facts?.description && <p className="mt-3 max-w-3xl text-[17px] leading-7 text-muted">{facts.description}</p>}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          {v ? (
            <section className="panel p-6" aria-labelledby="verdict-h">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="verdict-h" className="display text-[24px] uppercase leading-7">Verdict</h2>
                <span className="font-mono text-[13px] text-muted">{v.engine_version}</span>
              </div>
              <p className="mt-2 text-muted">
                Risk <span className={`font-mono text-[22px] tabular ${LEVELS[v.level].text}`}>{Math.round(v.score)}</span>
                <span className="font-mono tabular"> / 100</span>
              </p>
              <div className="mt-4">
                <RiskMeter score={v.score} level={v.level} />
              </div>
              <Reasons reasons={v.reasons} />
              <p className="mt-4 text-[13px] text-muted">
                Decided <Time iso={v.created_at} />. Below 30 is safe, 30–69 caution, 70 and above block.
              </p>
            </section>
          ) : (
            <EmptyState title="No verdict yet">This package is known to PhantomGate but has not been scored.</EmptyState>
          )}

          {pkg.signals.length > 0 && (
            <section className="panel p-6" aria-labelledby="signals-h">
              <h2 id="signals-h" className="display text-[24px] uppercase leading-7">Evidence</h2>
              <ul className="mt-4 divide-y divide-border">
                {pkg.signals.map((s, i) => (
                  <li key={i} className="py-3">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-mono text-[14px]">{s.kind}</span>
                      <span className="font-mono text-[13px] text-muted tabular">weight {s.weight}</span>
                      <span className="ml-auto text-[13px] text-muted">{s.engine_version}</span>
                    </div>
                    <Where evidence={s.evidence} />
                    {s.evidence && Object.keys(s.evidence).length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[13px] text-muted">Raw evidence</summary>
                        <pre className="mt-2 whitespace-pre-wrap break-all bg-surface-2 p-3 font-mono text-[12px] leading-4">
                          {JSON.stringify(s.evidence, null, 2)}
                        </pre>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="min-w-0 space-y-6">
          <section className="panel p-5" aria-labelledby="timeline-h">
            <h2 id="timeline-h" className="label text-text">Timeline</h2>
            <ol className="mt-3 space-y-3 border-l border-border-strong pl-4 text-[14px]">
              {phantom?.first_harvested_at && (
                <TimelineItem iso={phantom.first_harvested_at} label="Invented by AI models"
                  note={`${phantom.distinct_models} model(s), suggested ${phantom.occurrences} time(s)`} />
              )}
              {pkg.registry_created_at && <TimelineItem iso={pkg.registry_created_at} label={`Registered on ${ECOSYSTEM_LABEL[pkg.ecosystem]}`} />}
              {phantom?.registered_detected_at && <TimelineItem iso={phantom.registered_detected_at} label="Registration detected" />}
              {history.map((h, i) => (
                <TimelineItem key={i} iso={h.created_at} label={`Verdict: ${LEVELS[h.level].label} (${Math.round(h.score)})`} note={h.engine_version} />
              ))}
            </ol>
          </section>

          <section className="panel p-5" aria-labelledby="facts-h">
            <h2 id="facts-h" className="label text-text">Registry facts</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
              <Fact label="Latest version" value={facts?.latestVersion ?? pkg.latest_version} mono />
              {pkg.maintainer_count != null && <Fact label="Maintainers" value={pkg.maintainer_count.toString()} mono />}
              <Fact label={pkg.ecosystem === "npm" ? "Downloads, last week" : "Weekly downloads"} value={downloads != null ? number(downloads) : null} mono />
              {facts?.license && <Fact label="Licence" value={facts.license} />}
              {facts?.firstPublished && <Fact label="First published" value={<Time iso={facts.firstPublished} />} />}
              <Fact
                label="Source"
                value={repo ? <a className="link break-all" href={repo} rel="nofollow noopener">{repo.replace(/^https?:\/\//, "")}</a> : null}
              />
              <Fact label="Last checked" value={pkg.last_checked_at ? absoluteTime(pkg.last_checked_at) : null} />
            </dl>
          </section>

          {versions.length > 0 && (
            <section className="panel p-5" aria-labelledby="versions-h">
              <h2 id="versions-h" className="label text-text">Versions analysed</h2>
              <ul className="mt-3 space-y-2 text-[14px]">
                {versions.map((ver) => (
                  <li key={ver.version} className="flex flex-wrap items-baseline gap-x-3">
                    <span className="font-mono">{ver.version}</span>
                    {ver.has_install_hooks && <span className="text-[12px] text-caution">runs code at install</span>}
                    {ver.published_at && <span className="ml-auto text-[13px] text-muted"><Time iso={ver.published_at} /></span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

function Reasons({ reasons }: { reasons: Reason[] }) {
  if (!reasons?.length) return null;
  return (
    <ul className="mt-6 space-y-3">
      {reasons.map((r, i) => (
        <li key={i} className="flex gap-3 text-[15px] leading-6">
          <span className="mt-0.5 w-8 shrink-0 text-right font-mono text-[13px] text-muted tabular" aria-label={r.weight != null ? `weight ${r.weight}` : undefined}>
            {r.weight != null && r.weight > 0 ? `+${r.weight}` : r.weight ?? ""}
          </span>
          <div className="min-w-0 flex-1">
            <p>
              {r.message}
              {r.install_time && (
                <span className="ml-2 inline-block border border-caution px-1.5 align-middle font-mono text-[10px] uppercase leading-4 tracking-[0.08em] text-caution">
                  install-time
                </span>
              )}
            </p>
            {r.file && (
              <p className="mt-1 break-all font-mono text-[12px] leading-5 text-muted">
                {r.file}
                {r.line ? `:${r.line}` : ""}
              </p>
            )}
            {r.evidence && (
              <code className="mt-1 block whitespace-pre-wrap break-all border-l-2 border-border-strong bg-surface-2 px-3 py-1.5 font-mono text-[12px] leading-5 text-text">
                {r.evidence}
              </code>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** "file:line" and the matched line from a static-analysis signal, when it has them. */
function Where({ evidence }: { evidence: unknown }) {
  const e = (evidence ?? {}) as { file?: unknown; line?: unknown; evidence?: unknown };
  if (typeof e.file !== "string" || !e.file) return null;
  return (
    <p className="mt-1 break-all font-mono text-[12px] leading-5 text-muted">
      {e.file}
      {typeof e.line === "number" && e.line > 0 ? `:${e.line}` : ""}
      {typeof e.evidence === "string" && e.evidence && <span className="text-text"> · {e.evidence}</span>}
    </p>
  );
}

function TimelineItem({ iso, label, note }: { iso: string; label: string; note?: string }) {
  return (
    <li className="relative">
      <span className="absolute -left-[21px] top-2 size-2 rounded-full bg-border-strong" aria-hidden="true" />
      <div>{label}</div>
      <div className="text-[13px] text-muted">
        <Time iso={iso} />
        {note && <> · {note}</>}
      </div>
    </li>
  );
}

function Fact({ label, value, mono = false }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted">{label}</dt>
      <dd className={value == null ? "text-muted" : mono ? "font-mono tabular" : ""}>{value ?? "–"}</dd>
    </>
  );
}

async function UnanalysedPage({ eco, name, serviceDown }: { eco: Ecosystem; name: string; serviceDown: boolean }) {
  const lookup = await registryExists(eco, name);
  const facts = "exists" in lookup && lookup.exists ? await registryFacts(eco, name) : undefined;
  return <Unanalysed eco={eco} name={name} serviceDown={serviceDown} lookup={lookup} facts={facts} />;
}

function Unanalysed({
  eco,
  name,
  serviceDown,
  lookup,
  facts,
}: {
  eco: Ecosystem;
  name: string;
  serviceDown: boolean;
  lookup: RegistryLookup;
  facts?: RegistryFacts;
}) {
  const reg = ECOSYSTEM_LABEL[eco];
  const missing = "exists" in lookup && !lookup.exists;
  const exists = "exists" in lookup && lookup.exists;
  const cli = (
    <Terminal title="terminal" copy={`phantomgate check ${eco}:${name}`}>
      <span className="text-muted">$ </span>phantomgate check {eco}:{name}
    </Terminal>
  );
  return (
    <>
      <Header eco={eco} name={name}>
        {missing && <VerdictBadge level="phantom" size="lg" />}
        {exists && (
          <span className="border border-ink px-2 py-0.5 font-mono text-[11px] uppercase tracking-wide">
            exists · not analysed
          </span>
        )}
        {exists && (
          <a href={registryUrl(eco, name)} className="ml-auto inline-flex items-center gap-1.5 text-[14px] text-muted hover:text-text">
            View on {reg} <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
          </a>
        )}
      </Header>
      {facts?.description && <p className="mt-3 max-w-3xl text-[17px] leading-7 text-muted">{facts.description}</p>}
      <div className="mt-8 max-w-3xl space-y-6">
        {serviceDown && <ServiceDown />}
        {missing ? (
          <section className="panel p-6">
            <h2 className="display text-[24px] uppercase leading-7">No package with this name exists on {reg}</h2>
            <p className="mt-2 text-muted">
              If an AI assistant suggested it, the name may be invented. Don&rsquo;t install a similar-looking name instead:
              check what the code actually needs, and prefer an established package you can verify.
            </p>
            <div className="mt-4">{cli}</div>
          </section>
        ) : exists && facts ? (
          <>
            <section className="panel p-6">
              <h2 className="display text-[24px] uppercase leading-7">From the {reg} registry</h2>
              <dl className="mt-4 grid grid-cols-[minmax(0,10rem)_1fr] gap-x-6 gap-y-2.5 text-[14px]">
                <Fact label="Latest version" value={facts.latestVersion} mono />
                {eco === "pypi" && (
                  <Fact label="First published" value={facts.firstPublished && <Time iso={facts.firstPublished} />} />
                )}
                {eco === "pypi" && (
                  <Fact label="Latest release" value={facts.latestPublished && <Time iso={facts.latestPublished} />} />
                )}
                {eco === "pypi" && <Fact label="Releases" value={facts.releases != null ? number(facts.releases) : null} mono />}
                {eco === "npm" && (
                  <Fact
                    label="Downloads, last week"
                    value={facts.weeklyDownloads != null ? number(facts.weeklyDownloads) : null}
                    mono
                  />
                )}
                <Fact label="Licence" value={facts.license} />
                <Fact
                  label="Source"
                  value={
                    facts.repositoryUrl ? (
                      <a href={facts.repositoryUrl} className="link break-all">
                        {facts.repositoryUrl.replace(/^https?:\/\//, "")}
                      </a>
                    ) : null
                  }
                />
              </dl>
              {facts.installTimeNote && (
                <p className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[14px]">
                  {facts.installTimeCode ? (
                    <CircleAlert size={16} className="mt-0.5 shrink-0 text-caution" aria-hidden="true" />
                  ) : (
                    <CircleCheck size={16} className="mt-0.5 shrink-0 text-safe" aria-hidden="true" />
                  )}
                  <span>
                    <span className="font-medium">Install-time code: </span>
                    {facts.installTimeNote}.
                  </span>
                </p>
              )}
            </section>
            <section className="panel p-6">
              <h2 className="display text-[20px] uppercase leading-6">Facts, not a verdict</h2>
              <p className="mt-2 text-[14px] leading-6 text-muted">
                PhantomGate analyses the packages linked to AI-invented names. This one is a real, published package, and a
                clean-looking profile does not prove its code is safe. The CLI scores these same signals (age, release
                history, install scripts, lookalike names) into a verdict:
              </p>
              <div className="mt-4">{cli}</div>
            </section>
          </>
        ) : (
          <section className="panel p-6">
            <h2 className="display text-[24px] uppercase leading-7">
              {exists ? `It exists on ${reg}, but its details could not be read right now` : `${reg} could not be reached`}
            </h2>
            <p className="mt-2 text-muted">The CLI retries and gives a scored verdict:</p>
            <div className="mt-4">{cli}</div>
          </section>
        )}
      </div>
    </>
  );
}
