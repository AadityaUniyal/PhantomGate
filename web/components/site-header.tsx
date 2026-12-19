"use client";

import { ArrowRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Logo } from "@/components/logo";
import { REPO_URL } from "@/lib/config";
import { SITE_NAV as NAV, isActive } from "@/lib/nav";

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Close the mobile menu whenever the route changes.
  useEffect(() => setOpen(false), [pathname]);

  return (
    <header className="sticky top-0 z-40 px-3 pt-3 sm:px-4">
      <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-6 rounded-2xl border border-border bg-bg/70 pl-4 pr-2 shadow-[0_8px_32px_-12px_rgb(0_0_0/0.45)] backdrop-blur-xl sm:pl-5">
        <Link href="/" className="group flex items-center gap-2 font-medium" aria-label="PhantomGate home">
          <Logo glow />
          <span>PhantomGate</span>
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-0.5 text-[14px] md:flex">
          {NAV.map((n) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`rounded-lg px-3 py-1.5 transition-colors duration-[var(--dur-fast)] ${
                  active ? "bg-surface-2 text-text" : "text-muted hover:bg-surface-2/60 hover:text-text"
                }`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <a
            href={REPO_URL}
            className="hidden size-9 place-items-center rounded-lg border border-border-strong text-muted transition-colors hover:text-text sm:grid"
            aria-label="Source on GitHub"
            title="Source on GitHub"
          >
            <GitHubMark />
          </a>
          <ThemeToggle />
          <Link
            href="/dashboard"
            className="btn-primary hidden h-9 items-center gap-1.5 rounded-lg px-3.5 text-[14px] font-medium sm:inline-flex"
          >
            Open app <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="grid size-9 place-items-center rounded-lg border border-border-strong text-muted hover:text-text md:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={16} strokeWidth={1.5} /> : <Menu size={16} strokeWidth={1.5} />}
          </button>
        </div>
      </div>

      {open && (
        <div id="mobile-menu" className="mx-auto mt-2 max-w-[1200px] rounded-2xl border border-border bg-bg/95 backdrop-blur-xl md:hidden">
          <nav aria-label="Main" className="px-3 py-3">
            <ul className="grid gap-1">
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={isActive(pathname, n.href) ? "page" : undefined}
                    className="flex items-baseline justify-between rounded-md px-3 py-2.5 hover:bg-surface-1 aria-[current=page]:bg-surface-1"
                  >
                    <span className="font-medium">{n.label}</span>
                    <span className="text-[13px] text-muted">{n.blurb}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/dashboard" className="btn-primary mt-3 flex h-10 items-center justify-center gap-1.5 rounded-lg text-[14px] font-medium">
              Open the app <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}

function GitHubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}
