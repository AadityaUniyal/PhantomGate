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
    <footer className="mt-28 border-t border-border">
      <div className="mx-auto grid max-w-[1200px] gap-10 px-6 py-12 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
        <div>
          <Link href="/" className="inline-flex items-center gap-2 font-medium">
            <Logo />
            PhantomGate
          </Link>
          <p className="mt-3 max-w-sm text-[14px] leading-[22px] text-muted">
            A student research project on AI-hallucinated dependencies. It finds the package names models invent, watches
            the registries for anyone claiming them, and stops them at install.
          </p>
        </div>
        <FooterColumn title="Product" links={NAV.map((n) => ({ href: n.href, label: n.label }))} />
        <FooterColumn title="Project" links={PROJECT} />
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-[1200px] px-6 py-5 text-[13px] text-muted">
          Unregistered phantom names are never published: a list of them would be a shopping list for attackers.
        </p>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: { href: string; label: string }[] }) {
  return (
    <div>
      <h2 className="text-[13px] font-medium text-text">{title}</h2>
      <ul className="mt-3 grid gap-2 text-[14px] text-muted">
        {links.map((l) => (
          <li key={l.href}>
            {l.href.startsWith("/") ? (
              <Link href={l.href} className="hover:text-text">
                {l.label}
              </Link>
            ) : (
              <a href={l.href} className="hover:text-text">
                {l.label}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
