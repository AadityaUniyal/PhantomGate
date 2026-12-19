import type { Metadata } from "next";
import { ScanSearch } from "lucide-react";
import { Checker } from "@/components/checker";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Check dependencies",
  description: "Paste a requirements.txt, a package.json or the install commands an AI gave you, and see which packages do not exist.",
};

export default function CheckPage() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 pt-10 sm:px-6">
      <PageHeader icon={<ScanSearch size={18} strokeWidth={1.75} />} kicker="Before you press enter" title="Check your dependencies">
        Paste a <code className="font-mono text-text">requirements.txt</code>, a <code className="font-mono text-text">package.json</code>, or the
        install commands an AI assistant gave you. Every package is checked against PhantomGate&apos;s analysis and against
        PyPI or npm.
      </PageHeader>

      <div className="mt-8">
        <Checker />
      </div>

      <div className="mt-12 grid gap-6 text-[14px] leading-[22px] text-muted md:grid-cols-3">
        <div>
          <h2 className="display text-[20px] uppercase text-text">What gets sent</h2>
          <p className="mt-1">
            Your text is read in this browser. Only the package names go to the server, up to 50 at a time, and PhantomGate
            stores none of them.
          </p>
        </div>
        <div>
          <h2 className="display text-[20px] uppercase text-text">What the result means</h2>
          <p className="mt-1">
            <em>Phantom</em>: the name does not exist. <em>Exists</em>: it does, but PhantomGate has not analysed it. A verdict
            badge means PhantomGate analysed it.
          </p>
        </div>
        <div>
          <h2 className="display text-[20px] uppercase text-text">What it does not do</h2>
          <p className="mt-1">
            It does not read lockfiles, follow <code className="font-mono">-r</code> includes or score metadata. For that, run{" "}
            <code className="font-mono text-text">phantomgate scan</code> in your project.
          </p>
        </div>
      </div>
    </div>
  );
}
