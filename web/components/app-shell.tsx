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

/** The app's frame: a sidebar on large screens, a top bar and a bottom tab bar on small ones. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen flex-col overflow-hidden border-r border-border bg-surface-1/50 lg:flex">
        <div
          className="pointer-events-none absolute -left-16 -top-24 size-72 rounded-full bg-accent/20 blur-3xl [opacity:var(--glow-strength)]"
          aria-hidden="true"
        />
        <Link href="/" className="group relative flex h-16 items-center gap-2.5 px-5 font-medium" aria-label="PhantomGate home">
          <Logo glow size={22} />
          PhantomGate
        </Link>
        <nav aria-label="App" className="relative flex-1 overflow-y-auto px-3 py-3">
          {GROUPS.map((g) => (
            <div key={g} className="mb-5">
              <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle">{g}</p>
              <ul className="grid gap-0.5">
                {APP_NAV.filter((n) => n.group === g).map((n) => {
                  const Icon = APP_ICONS[n.href];
                  const active = isActive(pathname, n.href);
                  return (
                    <li key={n.href}>
                      <Link
                        href={n.href}
                        aria-current={active ? "page" : undefined}
                        className={`relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[14px] transition-colors duration-[var(--dur-fast)] ${
                          active
                            ? "bg-gradient-to-r from-[var(--phantom-bg)] to-transparent text-text before:absolute before:-left-3 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-r-full before:bg-accent before:shadow-[0_0_12px_var(--accent)]"
                            : "text-muted hover:bg-surface-2/60 hover:text-text"
                        }`}
                      >
                        <Icon size={16} strokeWidth={1.5} className={active ? "text-accent" : ""} aria-hidden="true" />
                        {n.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <div className="mb-5">
            <p className="px-2 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-subtle">Learn</p>
            <ul className="grid gap-0.5 text-[14px]">
              <SideLink href="/research" icon={<FlaskConical size={16} strokeWidth={1.5} aria-hidden="true" />}>
                Research
              </SideLink>
              <SideLink href="/docs" icon={<BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />}>
                Docs
              </SideLink>
            </ul>
          </div>
        </nav>
        <div className="relative p-3">
          <div className="spectral aurora overflow-hidden p-4">
            <p className="text-[13px] font-medium">Got an AI-written manifest?</p>
            <p className="mt-1 text-[12px] leading-[18px] text-muted">Paste it and see which packages don&apos;t exist.</p>
            <Link href="/check" className="btn-primary mt-3 flex h-8 items-center justify-center gap-1.5 rounded-lg text-[13px] font-medium">
              <ScanSearch size={14} aria-hidden="true" /> Check a file
            </Link>
          </div>
          <div className="mt-3 px-1 text-[12px] leading-5 text-muted">
            <a href={REPO_URL} className="inline-flex items-center gap-1 hover:text-text">
              Source on GitHub <ArrowUpRight size={12} aria-hidden="true" />
            </a>
            <p>Unregistered phantom names are never shown.</p>
          </div>
        </div>
      </aside>

      <div className="relative flex min-w-0 flex-col">
        <div
          className="aurora pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-50 [mask-image:linear-gradient(#000,transparent)]"
          aria-hidden="true"
        />
        <header className="sticky top-0 z-40 flex h-16 items-center gap-3 border-b border-border bg-bg/70 px-4 backdrop-blur-xl sm:px-6">
          <Link href="/" className="group flex items-center gap-2 font-medium lg:hidden" aria-label="PhantomGate home">
            <Logo glow />
            <span className="hidden sm:inline">PhantomGate</span>
          </Link>
          <p className="hidden text-[14px] text-muted lg:block">{APP_NAV.find((n) => isActive(pathname, n.href))?.blurb}</p>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden sm:block">
              <SearchBox />
            </div>
            <ThemeToggle />
          </div>
        </header>

        <main id="main" className="relative flex-1 pb-28 lg:pb-16">
          {children}
        </main>
      </div>

      {/* Bottom tab bar on phones and tablets */}
      <nav
        aria-label="App"
        className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-4 rounded-2xl border border-border bg-bg/85 p-1 pb-[max(4px,env(safe-area-inset-bottom))] shadow-[0_8px_32px_-8px_rgb(0_0_0/0.5)] backdrop-blur-xl lg:hidden"
      >
        {APP_NAV.map((n) => {
          const Icon = APP_ICONS[n.href];
          const active = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[11px] transition-colors ${
                active ? "bg-[var(--phantom-bg)] text-accent" : "text-muted"
              }`}
            >
              <Icon size={20} strokeWidth={1.5} aria-hidden="true" />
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
    <li>
      <Link href={href} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-muted hover:bg-surface-2/60 hover:text-text">
        {icon}
        {children}
      </Link>
    </li>
  );
}
