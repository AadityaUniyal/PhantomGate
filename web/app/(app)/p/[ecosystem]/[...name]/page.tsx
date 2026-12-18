import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { LEVELS, RiskMeter, VerdictBadge } from "@/components/verdict";
import { EmptyState, EcosystemChip, ServiceDown, Terminal, Time } from "@/components/ui";
import { getPackage, registryExists, type RegistryLookup } from "@/lib/data";
import { absoluteTime, number } from "@/lib/format";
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
  return { title: `${name} (${ECOSYSTEM_LABEL[eco]})`, description: `PhantomGate report for the ${ECOSYSTEM_LABEL[eco]} package ${name}.` };
}

export default async function PackagePage({ params }: { params: Params }) {
  const { eco, name } = await resolve(params);
  const pkg = await getPackage(eco, normalize(eco, name));

  return (
    <div className="mx-auto max-w-[1200px] px-6 pt-12">
      {pkg ? (
        <Report pkg={pkg} />
      ) : (
        <Unanalysed eco={eco} name={name} serviceDown={pkg === undefined} lookup={await registryExists(eco, name)} />
      )}
    </div>
  );
}

function Header({ eco, name, children }: { eco: Ecosystem; name: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <EcosystemChip ecosystem={eco} />
      <h1 className="min-w-0 break-all font-mono text-[28px] leading-9 tracking-normal">{name}</h1>
      {children}
    </header>
  );
}

function Report({ pkg }: { pkg: PackageReport }) {
  const v = pkg.verdict;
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

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {v ? (
            <section className="panel p-6" aria-labelledby="verdict-h">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="verdict-h" className="text-[18px] font-semibold">Verdict</h2>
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
              <h2 id="signals-h" className="text-[18px] font-semibold">Evidence</h2>
              <ul className="mt-4 divide-y divide-border">
                {pkg.signals.map((s, i) => (
                  <li key={i} className="py-3">
                    <div className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-mono text-[14px]">{s.kind}</span>
                      <span className="font-mono text-[13px] text-muted tabular">weight {s.weight}</span>
                      <span className="ml-auto text-[13px] text-muted">{s.engine_version}</span>
                    </div>
                    {s.evidence && Object.keys(s.evidence).length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-[13px] text-muted">Raw evidence</summary>
                        <pre className="mt-2 overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-[12px] leading-4">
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

        <aside className="space-y-6">
          <section className="panel p-5" aria-labelledby="timeline-h">
            <h2 id="timeline-h" className="text-[15px] font-semibold">Timeline</h2>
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
            <h2 id="facts-h" className="text-[15px] font-semibold">Registry facts</h2>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
              <Fact label="Latest version" value={pkg.latest_version} mono />
              <Fact label="Maintainers" value={pkg.maintainer_count?.toString()} mono />
              <Fact label="Weekly downloads" value={pkg.weekly_downloads != null ? number(pkg.weekly_downloads) : null} mono />
              <Fact label="Repository" value={pkg.repository_url ? <a className="break-all text-accent underline" href={pkg.repository_url} rel="nofollow noopener">{pkg.repository_url}</a> : null} />
              <Fact label="Last checked" value={pkg.last_checked_at ? absoluteTime(pkg.last_checked_at) : null} />
            </dl>
          </section>

          {versions.length > 0 && (
            <section className="panel p-5" aria-labelledby="versions-h">
              <h2 id="versions-h" className="text-[15px] font-semibold">Versions analysed</h2>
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
          <span>{r.message}</span>
        </li>
      ))}
    </ul>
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

function Unanalysed({ eco, name, serviceDown, lookup }: { eco: Ecosystem; name: string; serviceDown: boolean; lookup: RegistryLookup }) {
  const reg = ECOSYSTEM_LABEL[eco];
  const missing = "exists" in lookup && !lookup.exists;
  return (
    <>
      <Header eco={eco} name={name}>
        {missing && <VerdictBadge level="phantom" size="lg" />}
        {"exists" in lookup && lookup.exists && (
          <a href={registryUrl(eco, name)} className="ml-auto inline-flex items-center gap-1.5 text-[14px] text-muted hover:text-text">
            View on {reg} <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
          </a>
        )}
      </Header>
      <div className="mt-8 max-w-3xl space-y-6">
        {serviceDown && <ServiceDown />}
        <section className="panel p-6">
          {missing ? (
            <>
              <h2 className="text-[18px] font-semibold">No package with this name exists on {reg}</h2>
              <p className="mt-2 text-muted">
                If an AI assistant suggested it, the name may be invented. Don&rsquo;t install a similar-looking name instead:
                check what the code actually needs, and prefer an established package you can verify.
              </p>
            </>
          ) : "exists" in lookup ? (
            <>
              <h2 className="text-[18px] font-semibold">PhantomGate hasn&rsquo;t analysed this package</h2>
              <p className="mt-2 text-muted">
                It exists on {reg}. Only packages linked to AI-invented names are analysed here; for a verdict from its
                registry metadata (age, maintainers, install scripts, lookalike names), run the CLI:
              </p>
            </>
          ) : (
            <>
              <h2 className="text-[18px] font-semibold">{reg} could not be reached</h2>
              <p className="mt-2 text-muted">Whether this package exists is unknown right now. The CLI retries and reports the same thing:</p>
            </>
          )}
          <div className="mt-4">
            <Terminal title="terminal">
              <span className="text-muted">$ </span>phantomgate check {eco}:{name}
            </Terminal>
          </div>
        </section>
      </div>
    </>
  );
}
