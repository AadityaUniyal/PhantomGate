import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Instrument_Serif } from "next/font/google";
import Link from "next/link";
import { SearchBox } from "@/components/search-box";
import { ThemeToggle } from "@/components/theme-toggle";
import { REPO_URL } from "@/lib/config";
import "./globals.css";

const serif = Instrument_Serif({ weight: "400", style: "italic", subsets: ["latin"], variable: "--font-instrument-serif" });

export const metadata: Metadata = {
  title: { default: "PhantomGate — stop hallucinated dependencies", template: "%s · PhantomGate" },
  description:
    "PhantomGate finds the package names AI models invent, watches PyPI and npm for anyone registering them, and stops risky dependencies before install runs.",
};

// Applied before first paint so the page never flashes the wrong theme.
const themeScript = `try{var t=localStorage.getItem("theme");document.documentElement.dataset.theme=t==="light"?"light":"dark"}catch(e){}`;

const nav = [
  { href: "/feed", label: "Live feed" },
  { href: "/phantoms", label: "Phantom registry" },
  { href: "/#use", label: "Use it" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable} ${serif.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen font-sans">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface-2 focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-3">
            <Link href="/" className="flex items-center gap-2 font-medium" aria-label="PhantomGate home">
              <Logo />
              <span>PhantomGate</span>
            </Link>
            <nav aria-label="Main" className="flex items-center gap-5 text-[14px] text-muted">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="transition-colors duration-[var(--dur-instant)] hover:text-text">
                  {n.label}
                </Link>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-3">
              <SearchBox />
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main id="main">{children}</main>
        <footer className="mt-24 border-t border-border">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-2 px-6 py-8 text-[13px] text-muted">
            <span>PhantomGate · a student research project</span>
            <a href={REPO_URL} className="hover:text-text">
              Source on GitHub
            </a>
            <a href={`${REPO_URL}/blob/main/harvester/RESULTS.md`} className="hover:text-text">
              Harvest results
            </a>
            <span className="ml-auto">Unregistered phantom names are never published.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}

function Logo() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="4" fill="none" stroke="var(--accent)" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="3.5" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="2 2" />
    </svg>
  );
}
