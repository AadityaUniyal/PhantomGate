import type { Metadata } from "next";
import { EmptyState, PackageName, ServiceDown, Stat, Time } from "@/components/ui";
import { getRegisteredPhantoms, getStats } from "@/lib/data";
import { REPO_URL } from "@/lib/config";
import { number, percent } from "@/lib/format";

export const metadata: Metadata = {
  title: "Phantom registry",
  description: "Package names AI models invented that someone has since registered on PyPI or npm.",
};

export const revalidate = 60;

export default async function PhantomsPage() {
  const [stats, phantoms] = await Promise.all([getStats(), getRegisteredPhantoms()]);
  const p = stats?.phantoms;
  return (
    <div className="mx-auto max-w-[1200px] px-6 pt-12">
      <h1 className="text-[36px] font-semibold leading-[44px]">Phantom registry</h1>
      <p className="mt-3 max-w-prose text-muted">
        Package names that AI models recommended but that did not exist, and that someone has <em>since registered</em>.
        Names nobody has registered yet are watched but never listed here: a published list would be a shopping list for
        attackers.
      </p>

      {p && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat value={number(p.total)} label="Names invented" note={`${p.npm} npm · ${p.pypi} PyPI, from ${stats.harvest.models.length} local models`} />
          <Stat value={number(p.refused)} label="Refused by the registry" note="Held npm scopes, standard-library or too-similar names" />
          <Stat value={number(p.watched)} label="Watched, unregistered" note={stats.watch.last ? <>Last checked <Time iso={stats.watch.last.finished_at} /></> : "Not checked yet"} />
          <Stat value={number(p.registered)} label="Registered since" note={p.total ? `${percent(p.registered, p.total)} of invented names` : undefined} />
        </div>
      )}

      <h2 className="mt-12 text-[22px] font-semibold leading-[30px]">Registered phantoms</h2>
      <div className="mt-4">
        {!phantoms ? (
          <ServiceDown />
        ) : phantoms.length === 0 ? (
          <EmptyState title="None registered so far">
            None of the {p ? number(p.watched) : ""} watched names has been registered on PyPI or npm. When one is, it
            appears here and in the live feed, and its code is analysed. How the names were found:{" "}
            <a className="text-accent underline" href={`${REPO_URL}/blob/main/harvester/RESULTS.md`}>
              harvest results
            </a>
            .
          </EmptyState>
        ) : (
          <div className="panel overflow-x-auto">
            <table className="w-full text-left text-[14px]">
              <thead className="border-b border-border text-[13px] text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Package</th>
                  <th scope="col" className="px-4 py-2 font-medium">Models</th>
                  <th scope="col" className="px-4 py-2 font-medium">Times suggested</th>
                  <th scope="col" className="px-4 py-2 font-medium">First harvested</th>
                  <th scope="col" className="px-4 py-2 font-medium">Registration detected</th>
                </tr>
              </thead>
              <tbody>
                {phantoms.map((ph) => (
                  <tr key={`${ph.ecosystem}:${ph.name}`} className="border-b border-border last:border-0">
                    <td className="px-4 py-3"><PackageName ecosystem={ph.ecosystem} name={ph.name} /></td>
                    <td className="px-4 py-3 font-mono tabular">{ph.distinct_models}</td>
                    <td className="px-4 py-3 font-mono tabular">{ph.occurrences}</td>
                    <td className="px-4 py-3 text-muted">{ph.first_harvested_at ? <Time iso={ph.first_harvested_at} /> : "–"}</td>
                    <td className="px-4 py-3 text-muted">{ph.registered_detected_at ? <Time iso={ph.registered_detected_at} /> : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
