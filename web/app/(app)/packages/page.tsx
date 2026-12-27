import type { Metadata } from "next";
import Link from "next/link";
import { OctagonX, PackageSearch, ScanSearch, TriangleAlert, Wrench } from "lucide-react";
import { PackageTable, type PackageRow } from "@/components/package-table";
import { EmptyState, PageHeader, ServiceDown, Stat } from "@/components/ui";
import { getAnalysedPackages } from "@/lib/data";
import { REPO_URL } from "@/lib/config";
import { number } from "@/lib/format";

export const metadata: Metadata = {
  title: "Analysed packages",
  description: "Every PyPI and npm package PhantomGate's static analyzer has read, with its verdict and the evidence behind it.",
};

export const revalidate = 60;

const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function PackagesPage() {
  const packages = await getAnalysedPackages();
  const rows: PackageRow[] = (packages ?? [])
    .filter((p) => p.verdict)
    .map((p) => {
      const v = p.verdict!;
      return {
        ecosystem: p.ecosystem,
        name: p.name,
        version: p.latest_version,
        level: v.level,
        score: v.score,
        installTime: (v.reasons ?? []).some((r) => r.install_time) || p.versions.some((x) => x.has_install_hooks),
        finding: v.reasons?.[0]?.message ?? null,
        analysed: DATE.format(new Date(v.created_at)),
      };
    });
  const count = (l: PackageRow["level"]) => rows.filter((r) => r.level === l).length;

  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 sm:px-6">
      <PageHeader icon={<PackageSearch size={18} strokeWidth={1.75} />} kicker="Static analysis" title="Analysed packages">
        Every package the analyzer has read, without installing or running it: any AI-invented name that gets registered, and
        a reference set of popular packages that shows how often good packages are flagged. Open one to see each finding
        with its file and line.
      </PageHeader>

      {packages && rows.length > 0 && (
        <div className="mt-8 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Stat icon={<ScanSearch size={16} strokeWidth={1.75} />} value={number(rows.length)} label="Packages analysed" note="Archives read as data, never run" />
          <Stat icon={<OctagonX size={16} strokeWidth={1.75} />} value={number(count("block"))} label="Blocked" note="Needs a decisive pattern in install-time code" />
          <Stat icon={<TriangleAlert size={16} strokeWidth={1.75} />} value={number(count("caution"))} label="Caution" note="Real install-time behaviour worth a look" />
          <Stat icon={<Wrench size={16} strokeWidth={1.75} />} value={number(rows.filter((r) => r.installTime).length)} label="Run code at install" note="Install scripts, setup.py builds or .pth hooks" />
        </div>
      )}

      <div className="mt-10">
        {!packages ? (
          <ServiceDown />
        ) : rows.length === 0 ? (
          <EmptyState title="Nothing analysed yet">
            The analyzer runs when a watched name is registered. Until then this list stays empty.
          </EmptyState>
        ) : (
          <PackageTable rows={rows} />
        )}
      </div>

      <p className="mt-6 max-w-prose text-[13px] leading-5 text-muted">
        Verdicts come from the static analyzer: a package is blocked only for decisive evidence, such as a credential
        stealer or a reconnaissance beacon in code that runs at install, and everything else is capped at caution.{" "}
        <a className="link" href={`${REPO_URL}/tree/main/analyzer#what-it-looks-for`}>
          What it looks for
        </a>{" "}
        · <Link className="link" href="/research#analyzer">How often it flags good packages</Link>
      </p>
    </div>
  );
}
