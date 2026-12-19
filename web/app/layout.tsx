import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Instrument_Serif } from "next/font/google";
import { Spotlight } from "@/components/spotlight";
import { SITE_URL } from "@/lib/config";
import "./globals.css";

const serif = Instrument_Serif({ weight: "400", style: "italic", subsets: ["latin"], variable: "--font-instrument-serif" });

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
        {children}
        <Spotlight />
      </body>
    </html>
  );
}
