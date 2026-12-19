import type { Metadata } from "next";
import { Archivo, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

// Condensed Archivo for display type, IBM Plex for reading and for package names.
const display = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo" });
const sans = IBM_Plex_Sans({ subsets: ["latin"], variable: "--font-plex-sans" });
const mono = IBM_Plex_Mono({ weight: ["400", "500", "600"], subsets: ["latin"], variable: "--font-plex-mono" });

export const metadata: Metadata = {
  title: { default: "PhantomGate — stop hallucinated dependencies", template: "%s · PhantomGate" },
  description:
    "PhantomGate finds the package names AI models invent, watches PyPI and npm for anyone registering them, and stops risky dependencies before install runs.",
  metadataBase: new URL(SITE_URL),
  openGraph: {
    type: "website",
    siteName: "PhantomGate",
    url: "/",
    title: "PhantomGate — stop hallucinated dependencies",
    description: "AI assistants sometimes recommend packages that were never published. PhantomGate finds those names first and stops them before install runs.",
  },
  twitter: { card: "summary_large_image" },
};

// Applied before first paint so the page never flashes the wrong theme. A theme the visitor
// picked with the toggle wins; otherwise follow the system setting, and keep following it.
// Entrance animations wait for the first rendered frame (the "motion" class).
const themeScript = `try{var d=document.documentElement,m=matchMedia("(prefers-color-scheme: light)"),s=function(){var t=localStorage.getItem("theme");d.dataset.theme=t==="light"||t==="dark"?t:m.matches?"light":"dark"};s();m.addEventListener("change",s);requestAnimationFrame(function(){d.classList.add("motion")})}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning
      className={`${display.variable} ${sans.variable} ${mono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen font-sans">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:bg-signal focus:px-3 focus:py-2 focus:text-on-signal"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
