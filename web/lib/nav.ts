// One place for every navigation list, so the header, sidebar, tab bar and footer never disagree.

export type NavItem = { href: string; label: string; blurb: string };

/** The marketing site: the story and the reading material. */
export const SITE_NAV: NavItem[] = [
  { href: "/#slip", label: "Story", blurb: "Why invented packages are dangerous" },
  { href: "/#tour", label: "Product", blurb: "What PhantomGate does, tab by tab" },
  { href: "/research", label: "Research", blurb: "What we measured, and the limits" },
  { href: "/docs", label: "Docs", blurb: "CLI, GitHub Action, verdicts" },
];

/** The app: live data and tools. Icons are attached in the components that render them. */
export const APP_NAV = [
  { href: "/dashboard", label: "Overview", blurb: "Live status at a glance", group: "Monitor" },
  { href: "/feed", label: "Live feed", blurb: "Alerts as they happen", group: "Monitor" },
  { href: "/packages", label: "Packages", blurb: "Every package the analyzer has read", group: "Monitor" },
  { href: "/phantoms", label: "Registry", blurb: "Invented names someone registered", group: "Monitor" },
  { href: "/check", label: "Check", blurb: "Paste a manifest, see what's fake", group: "Tools" },
] as const;

export type AppHref = (typeof APP_NAV)[number]["href"];

/** Kept for the footer: every top-level destination once. */
export const NAV: NavItem[] = [
  ...APP_NAV.map(({ href, label, blurb }) => ({ href, label, blurb })),
  { href: "/research", label: "Research", blurb: "What we measured, and the limits" },
  { href: "/docs", label: "Docs", blurb: "CLI, GitHub Action, verdicts" },
];

/** True when `href` is the current section (a section owns its sub-paths; /p/* belongs to Packages). */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/packages" && pathname.startsWith("/p/")) return true;
  return pathname === href || pathname.startsWith(href + "/");
}
