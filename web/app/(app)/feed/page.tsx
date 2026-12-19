import type { Metadata } from "next";
import { LiveFeed } from "@/components/live-feed";
import { Radio } from "lucide-react";
import { LiveIndicator, PageHeader, ServiceDown } from "@/components/ui";
import { getAlerts } from "@/lib/data";

export const metadata: Metadata = {
  title: "Live threat feed",
  description: "Alerts when an AI-invented package name is registered or malicious install-time code is found.",
};

export const revalidate = 30;

export default async function FeedPage() {
  const alerts = await getAlerts(100);
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 sm:px-6">
      <PageHeader
        icon={<Radio size={18} strokeWidth={1.75} />}
        kicker="As it happens"
        title="Live threat feed"
        aside={<LiveIndicator label="Watching PyPI and npm" />}
      >
        Every alert PhantomGate raises: a package name that AI models invented has been registered on PyPI or npm, or
        static analysis found malicious code that runs when the package installs.
      </PageHeader>
      <div className="mt-8">{alerts ? <LiveFeed initial={alerts} /> : <ServiceDown />}</div>
    </div>
  );
}
