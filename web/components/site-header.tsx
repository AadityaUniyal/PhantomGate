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

  // Close the mobile menu whenever the route changes, and on Escape (focus goes back to the button).
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      document.getElementById("menu-button")?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-40 border-b-[1.5px] border-ink bg-bg">
      <div className="hazard h-1.5" aria-hidden="true" />
      <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-6 px-6">
        <Link href="/" className="flex items-center gap-2.5" aria-label="PhantomGate home">
          <Logo />
          <span className="display text-[21px] uppercase leading-none tracking-[0.02em]">PhantomGate</span>
        </Link>

        <nav aria-label="Main" className="hidden h-full items-stretch md:flex">
          {NAV.map((n, i) => {
            const active = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex items-center gap-1.5 border-l border-border px-4 text-[13px] font-medium uppercase tracking-[0.08em] transition-colors last:border-r ${
                  active ? "bg-signal text-on-signal" : "text-muted hover:bg-surface-2 hover:text-text"
                }`}
              >
                <span className={`font-mono text-[10px] ${active ? "" : "text-subtle"}`}>0{i + 1}</span>
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <a
            href={REPO_URL}
            className="btn-ghost hidden size-9 place-items-center text-text sm:grid"
            aria-label="Source on GitHub"
            title="Source on GitHub"
          >
            <GitHubMark />
          </a>
          <ThemeToggle />
          <Link href="/dashboard" className="btn-primary hidden h-9 items-center gap-1.5 px-3.5 text-[13px] uppercase tracking-[0.06em] sm:inline-flex">
            Open the app <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <button
            type="button"
            id="menu-button"
            className="btn-ghost grid size-9 place-items-center md:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X size={16} strokeWidth={1.75} /> : <Menu size={16} strokeWidth={1.75} />}
          </button>
        </div>
      </div>

      {open && (
        <div id="mobile-menu" className="border-t-[1.5px] border-ink bg-bg md:hidden">
          <nav aria-label="Main" className="mx-auto max-w-[1200px] px-6 py-3">
            <ul className="divide-y divide-border">
              {NAV.map((n, i) => (
                <li key={n.href}>
                  <Link
                    href={n.href}
                    aria-current={isActive(pathname, n.href) ? "page" : undefined}
                    className="flex items-baseline gap-3 px-1 py-3 aria-[current=page]:bg-signal aria-[current=page]:text-on-signal"
                  >
                    <span className="font-mono text-[11px] text-subtle">0{i + 1}</span>
                    <span className="font-medium uppercase tracking-[0.06em]">{n.label}</span>
                    <span className="ml-auto text-[13px] text-muted">{n.blurb}</span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href="/dashboard" className="btn-primary mt-3 flex h-11 items-center justify-center gap-1.5 text-[14px] uppercase tracking-[0.06em]">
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
