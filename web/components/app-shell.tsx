"use client";

import { ArrowUpRight, BookOpen, FlaskConical } from "lucide-react";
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
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-border bg-surface-1/40 lg:flex">
        <Link href="/" className="flex h-14 items-center gap-2 border-b border-border px-5 font-medium" aria-label="PhantomGate home">
          <Logo />
          PhantomGate
        </Link>
        <nav aria-label="App" className="flex-1 overflow-y-auto px-3 py-4">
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
                        className={`flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[14px] transition-colors duration-[var(--dur-instant)] ${
                          active ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2/60 hover:text-text"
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
        <div className="border-t border-border p-4 text-[12px] leading-5 text-muted">
          <a href={REPO_URL} className="inline-flex items-center gap-1 hover:text-text">
            Source on GitHub <ArrowUpRight size={12} aria-hidden="true" />
          </a>
          <p className="mt-1">Unregistered phantom names are never shown.</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur-md sm:px-6">
          <Link href="/" className="flex items-center gap-2 font-medium lg:hidden" aria-label="PhantomGate home">
            <Logo />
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

        <main id="main" className="flex-1 pb-28 lg:pb-16">
          {children}
        </main>
      </div>

      {/* Bottom tab bar on phones and tablets */}
      <nav
        aria-label="App"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-border bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        {APP_NAV.map((n) => {
          const Icon = APP_ICONS[n.href];
          const active = isActive(pathname, n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-1 py-2.5 text-[11px] ${active ? "text-accent" : "text-muted"}`}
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
      <Link href={href} className="flex items-center gap-2.5 rounded-md px-2 py-1.5 text-muted hover:bg-surface-2/60 hover:text-text">
        {icon}
        {children}
      </Link>
    </li>
  );
}
