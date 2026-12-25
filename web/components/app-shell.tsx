"use client";

import { ArrowUpRight, BookOpen, FlaskConical, ScanSearch } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_ICONS } from "@/components/app-icons";
import { Logo } from "@/components/logo";
import { SearchBox } from "@/components/search-box";
import { ThemeToggle } from "@/components/theme-toggle";
import { REPO_URL } from "@/lib/config";
import { APP_NAV, isActive } from "@/lib/nav";

const GROUPS = ["Monitor", "Tools"] as const;

/** The app's frame: a ruled sidebar on large screens, a top bar and a bottom tab bar on small ones. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[244px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto border-r-[1.5px] border-ink bg-surface-1 lg:flex">
        <div className="hazard h-1.5" aria-hidden="true" />
        <Link href="/" className="flex h-[62px] shrink-0 items-center gap-2.5 border-b-[1.5px] border-ink px-5" aria-label="PhantomGate home">
          <Logo />
          <span className="display text-[21px] uppercase leading-none tracking-[0.02em]">PhantomGate</span>
        </Link>
        <nav aria-label="App" className="flex-1 py-3">
          {GROUPS.map((g) => (
            <div key={g} className="mb-3.5">
              <p className="label px-5 pb-1.5">{g}</p>
              <ul className="border-y border-border">
                {APP_NAV.filter((n) => n.group === g).map((n) => {
                  const Icon = APP_ICONS[n.href];
                  const active = isActive(pathname, n.href);
                  const code = String(APP_NAV.findIndex((x) => x.href === n.href) + 1).padStart(2, "0");
                  return (
                    <li key={n.href} className="border-b border-border last:border-b-0">
                      <Link
                        href={n.href}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 px-5 py-2 text-[14px] font-medium transition-colors duration-[var(--dur-instant)] ${
                          active ? "bg-signal text-on-signal" : "hover:bg-surface-2"
                        }`}
                      >
                        <span className={`font-mono text-[11px] tabular ${active ? "" : "text-subtle"}`}>{code}</span>
                        <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
                        {n.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div>
            <p className="label px-5 pb-1.5">Learn</p>
            <ul className="border-y border-border text-[14px]">
              <SideLink href="/research" icon={<FlaskConical size={16} strokeWidth={1.75} aria-hidden="true" />}>
                Research
              </SideLink>
              <SideLink href="/docs" icon={<BookOpen size={16} strokeWidth={1.75} aria-hidden="true" />}>
                Docs
              </SideLink>
            </ul>
          </div>
        </nav>
        <div className="shrink-0 p-4">
          <div className={`border-[1.5px] border-ink bg-bg p-4 [@media(max-height:760px)]:hidden ${isActive(pathname, "/check") ? "hidden" : ""}`}>
            <p className="display text-[19px] uppercase leading-5">Got an AI-written manifest?</p>
            <p className="mt-2 text-[12px] leading-[18px] text-muted">Paste it and see which packages don&apos;t exist.</p>
            <Link href="/check" className="btn-primary mt-3 flex h-9 items-center justify-center gap-1.5 text-[12px] uppercase tracking-[0.08em]">
              <ScanSearch size={14} aria-hidden="true" /> Check a file
            </Link>
          </div>
          <div className="mt-3 text-[12px] leading-5 text-muted first:mt-0">
            <a href={REPO_URL} className="inline-flex items-center gap-1 hover:text-text">
              Source on GitHub <ArrowUpRight size={12} aria-hidden="true" />
            </a>
            <p>Unregistered phantom names are never shown.</p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 border-b-[1.5px] border-ink bg-bg">
          <div className="hazard h-1.5 lg:hidden" aria-hidden="true" />
          <div className="flex h-[62px] items-center gap-3 px-4 sm:px-6 lg:mt-1.5 lg:h-[62px]">
            <Link href="/" className="flex items-center gap-2.5 lg:hidden" aria-label="PhantomGate home">
              <Logo />
              <span className="display hidden text-[21px] uppercase leading-none sm:inline">PhantomGate</span>
            </Link>
            <p className="label hidden lg:block">{APP_NAV.find((n) => isActive(pathname, n.href))?.blurb}</p>
            <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
              <div className="min-w-0 flex-1 sm:flex-none">
                <SearchBox />
              </div>
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main id="main" className="flex-1 pb-28 lg:pb-16">
          {children}
        </main>
      </div>

      {/* Bottom tab bar on phones and tablets */}
      <nav
        aria-label="App"
        style={{ gridTemplateColumns: `repeat(${APP_NAV.length}, minmax(0, 1fr))` }}
        className="fixed inset-x-0 bottom-0 z-40 grid border-t-[1.5px] border-ink bg-surface-1 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {APP_NAV.map((n, i) => {
          const Icon = APP_ICONS[n.href];
          const active = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-col items-center gap-1 px-0.5 py-2.5 text-center text-[10px] font-medium uppercase leading-tight tracking-[0.04em] ${i ? "border-l border-border" : ""} ${
                active ? "bg-signal text-on-signal" : "text-muted"
              }`}
            >
              <Icon size={19} strokeWidth={1.75} aria-hidden="true" />
              {n.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function SideLink({ href, icon, children }: { href: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="border-b border-border last:border-b-0">
      <Link href={href} className="flex items-center gap-3 px-5 py-2 font-medium hover:bg-surface-2">
        <span className="w-[15px]" aria-hidden="true" />
        {icon}
        {children}
      </Link>
    </li>
  );
}
