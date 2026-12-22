import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleAlert, CircleCheck, Eye, Ghost, LayoutDashboard, PackageOpen, ScanSearch, Siren } from "lucide-react";
import { AlertRow } from "@/components/alerts";
import { Heartbeat, SplitBar } from "@/components/charts";
import { SearchBox } from "@/components/search-box";
import { EmptyState, LiveIndicator, PageHeader, ServiceDown, Stat, Time } from "@/components/ui";
import { getAlerts, getStats, getWatchHistory } from "@/lib/data";
import { number, relativeTime } from "@/lib/format";

export const metadata: Metadata = {
  title: "Overview",
  description: "Live status of PhantomGate: invented package names, the registry watcher, analysis and alerts.",
};

export const revalidate = 60;

const WATCH_EVERY_MIN = 30;

export default async function DashboardPage() {
  const [stats, runs, alerts] = await Promise.all([getStats(), getWatchHistory(96), getAlerts(5)]);
  const now = Date.now();
  const p = stats?.phantoms;
  const last = runs?.[0];
  const minutesSince = last ? (now - new Date(last.finished_at).getTime()) / 60_000 : Infinity;
  const healthy = minutesSince <= WATCH_EVERY_MIN * 1.5;
  const runs24 = runs?.filter((r) => now - new Date(r.finished_at).getTime() <= 24 * 3600_000).length ?? 0;
  // Expect runs only for the part of the last 24 hours the watcher has existed, so a young
  // history doesn't read as missed runs.
  const oldest = runs?.length ? new Date(runs[runs.length - 1].started_at).getTime() : now;
  const windowMin = Math.min(24 * 60, (now - oldest) / 60_000);
  const expected24 = Math.max(1, Math.floor(windowMin / WATCH_EVERY_MIN) + 1);

  return (
    <div className="mx-auto max-w-[1100px] px-4 pt-10 sm:px-6">
      <PageHeader
        icon={<LayoutDashboard size={18} strokeWidth={1.75} />}
        kicker="Live status"
        title="Overview"
        aside={<LiveIndicator label="Updates every minute" />}
      >
        Everything PhantomGate knows right now. Counts only — names stay private until registered.
      </PageHeader>

      {!stats || !p ? (
        <div className="mt-8">
          <ServiceDown />
        </div>
      ) : (
        <>
          <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Stat icon={<Ghost size={16} strokeWidth={1.75} />} value={number(p.total)} label="Invented names" note={`From ${stats.harvest.models.length} models, ${number(stats.harvest.responses)} responses`} />
            <Stat icon={<Eye size={16} strokeWidth={1.75} />} value={number(p.watched)} label="Being watched" note="Re-checked on PyPI and npm" />
            <Stat icon={<PackageOpen size={16} strokeWidth={1.75} />} value={number(p.registered)} label="Registered since" note={p.registered === 0 ? "None claimed so far" : "See the registry"} />
            <Stat icon={<Siren size={16} strokeWidth={1.75} />} value={number(stats.alerts)} label="Alerts raised" note={stats.alerts === 0 ? "Nothing to report" : "See the live feed"} />
          </div>

          <section className="panel mt-6 p-5" aria-labelledby="hb-h">
            <div className="flex flex-wrap items-start gap-3">
              <div>
                <h2 id="hb-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
                  Watcher heartbeat
                </h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  Each bar is one run of the registry watcher, placed by time. It is scheduled every {WATCH_EVERY_MIN} minutes, so
                  gaps mean missed runs.
                </p>
              </div>
              <span
                className={`ml-auto inline-flex items-center gap-1.5 border-[1.5px] border-current px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-[0.06em] ${
                  healthy ? "bg-[var(--safe-bg)] text-safe" : "bg-[var(--caution-bg)] text-caution"
                }`}
              >
                {healthy ? <CircleCheck size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}
                {last
                  ? `${healthy ? "On schedule" : "Behind schedule"} · last run ${relativeTime(last.finished_at, now)}`
                  : "No runs yet"}
              </span>
            </div>
            <div className="mt-5">{runs ? <Heartbeat runs={runs} now={now} expectedEveryMin={WATCH_EVERY_MIN} expected={expected24} /> : <ServiceDown />}</div>
            <p className="mt-4 text-[13px] text-muted tabular">
              {runs24} of about {expected24} expected run{expected24 === 1 ? "" : "s"} in the last 24 hours ·{" "}
              {number(stats.watch.runs)} in total
              {last && (
                <>
                  {" "}
                  · last checked {number(last.checked)} names <Time iso={last.finished_at} />
                </>
              )}
            </p>
          </section>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section className="panel p-5" aria-labelledby="eco-h">
              <h2 id="eco-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
                Where the invented names point
              </h2>
              <p className="mb-5 mt-0.5 text-[13px] text-muted">Which registry the models told people to install from.</p>
              <SplitBar
                title="Invented names by registry"
                segments={[
                  { label: "npm", value: p.npm, color: "var(--series-1)" },
                  { label: "PyPI", value: p.pypi, color: "var(--series-2)" },
                ]}
              />
            </section>
            <section className="panel p-5" aria-labelledby="claim-h">
              <h2 id="claim-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
                Could someone register them?
              </h2>
              <p className="mb-5 mt-0.5 text-[13px] text-muted">Registry rules already protect some names; the rest are open targets.</p>
              <SplitBar
                title="Invented names by whether they can be registered"
                segments={[
                  { label: "Open", value: p.open, color: "var(--block)", note: "anyone could claim them" },
                  { label: "Refused", value: p.refused, color: "var(--safe)", note: "held scope, stdlib or too similar" },
                ]}
              />
            </section>
          </div>

          <section className="panel mt-6 p-5" aria-labelledby="an-h">
            <h2 id="an-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
              Analysis
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              The analyzer reads packages without running them: any watched name that gets registered, and popular packages
              as a check on false alarms.{" "}
              <Link href="/packages" className="link text-text">
                All analysed packages
              </Link>
            </p>
            {stats.analysis.packages === 0 ? (
              <p className="mt-4 text-[14px] text-muted">
                Nothing analysed yet: none of the watched names has been registered.
              </p>
            ) : (
              <div className="mt-5">
                <SplitBar
                  title="Analysed packages by verdict"
                  segments={[
                    { label: "Block", value: stats.analysis.block, color: "var(--block)" },
                    { label: "Caution", value: stats.analysis.caution, color: "var(--caution)" },
                    { label: "Safe", value: stats.analysis.safe, color: "var(--safe)" },
                  ]}
                />
              </div>
            )}
          </section>
        </>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section aria-labelledby="al-h">
          <div className="mb-3 flex items-center">
            <h2 id="al-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
              Latest alerts
            </h2>
            <Link href="/feed" className="ml-auto inline-flex items-center gap-1 text-[13px] link">
              Live feed <ArrowRight size={13} aria-hidden="true" />
            </Link>
          </div>
          {!alerts ? (
            <ServiceDown />
          ) : alerts.length === 0 ? (
            <EmptyState title="No alerts yet">Nothing registered, nothing blocked. Quiet is the good outcome.</EmptyState>
          ) : (
            <ul className="panel overflow-hidden">
              {alerts.map((a) => (
                <AlertRow key={a.id} alert={a} />
              ))}
            </ul>
          )}
        </section>
        <section className="panel p-5" aria-labelledby="qa-h">
          <h2 id="qa-h" className="display text-[22px] uppercase leading-7 tracking-[0.02em]">
            Check something
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">One package, or a whole file.</p>
          <div className="mt-4 [&_form]:w-full [&_input]:w-full">
            <SearchBox />
          </div>
          <Link href="/check" className="btn-ghost mt-3 flex h-10 items-center justify-center gap-2 rounded-lg text-[14px]">
            <ScanSearch size={16} aria-hidden="true" /> Check a manifest
          </Link>
        </section>
      </div>
    </div>
  );
}
