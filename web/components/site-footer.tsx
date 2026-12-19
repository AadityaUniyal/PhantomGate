import Link from "next/link";
import { Logo } from "@/components/logo";
import { REPO_URL } from "@/lib/config";
import { NAV } from "@/lib/nav";

const PROJECT = [
  { href: REPO_URL, label: "Source on GitHub" },
  { href: `${REPO_URL}/blob/main/docs/DESIGN.md`, label: "Design document" },
  { href: `${REPO_URL}/blob/main/harvester/RESULTS.md`, label: "Harvest results" },
];

export function SiteFooter() {
  return (
    <footer className="mt-32 border-t-[1.5px] border-ink">
      <div className="hazard h-2" aria-hidden="true" />
      <div className="mx-auto grid max-w-[1200px] gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <Link href="/" className="inline-flex items-center gap-2.5">
            <Logo />
            <span className="display text-[21px] uppercase leading-none tracking-[0.02em]">PhantomGate</span>
          </Link>
          <p className="mt-4 max-w-sm text-[14px] leading-[22px] text-muted">
            A student research project on AI-hallucinated dependencies. It finds the package names models invent, watches
            the registries for anyone claiming them, and stops them at install.
          </p>
        </div>
        <FooterColumn title="Product" links={NAV.map((n) => ({ href: n.href, label: n.label }))} />
        <FooterColumn title="Project" links={PROJECT} />
      </div>
      <div className="border-t border-border-strong">
        <p className="mx-auto max-w-[1200px] px-6 py-4 font-mono text-[12px] uppercase tracking-[0.08em] text-muted">
          Unregistered phantom names are never published: a list of them would be a shopping list for attackers.
        </p>
      </div>
      <div className="overflow-hidden border-t-[1.5px] border-ink bg-ink">
        <p
          aria-hidden="true"
          className="display mx-auto max-w-[1200px] select-none px-4 pt-3 text-center text-[clamp(52px,14.6vw,200px)] uppercase leading-[0.82] text-bg"
        >
          PhantomGate
        </p>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <div>
      <h2 className="label">{title}</h2>
      <ul className="mt-3 grid gap-2 text-[14px]">
        {links.map((l) => (
          <li key={l.href}>
            {l.href.startsWith("/") ? (
              <Link href={l.href} className="underline-offset-4 hover:underline">
                {l.label}
              </Link>
            ) : (
              <a href={l.href} className="underline-offset-4 hover:underline">
                {l.label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
