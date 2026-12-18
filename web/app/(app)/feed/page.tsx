import type { Metadata } from "next";
import { LiveFeed } from "@/components/live-feed";
import { ServiceDown } from "@/components/ui";
import { getAlerts } from "@/lib/data";

export const metadata: Metadata = {
  title: "Live threat feed",
  description: "Alerts when an AI-invented package name is registered or malicious install-time code is found.",
};

export const revalidate = 30;

export default async function FeedPage() {
  const alerts = await getAlerts(100);
  return (
    <div className="mx-auto max-w-[1200px] px-6 pt-12">
      <h1 className="text-[36px] font-semibold leading-[44px]">Live threat feed</h1>
      <p className="mt-3 max-w-prose text-muted">
        Every alert PhantomGate raises: a package name that AI models invented has been registered on PyPI or npm, or
        static analysis found malicious code that runs when the package installs.
      </p>
      <div className="mt-8">{alerts ? <LiveFeed initial={alerts} /> : <ServiceDown />}</div>
    </div>
  );
}
