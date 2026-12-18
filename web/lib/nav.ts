// One list drives the header, the mobile menu and the footer, so they never disagree.

export type NavItem = { href: string; label: string; blurb: string };

export const NAV: NavItem[] = [
  { href: "/check", label: "Check", blurb: "Paste a manifest, see what's fake" },
  { href: "/feed", label: "Live feed", blurb: "Alerts as they happen" },
  { href: "/phantoms", label: "Registry", blurb: "Invented names someone registered" },
  { href: "/research", label: "Research", blurb: "What we measured, and the limits" },
  { href: "/docs", label: "Docs", blurb: "CLI, GitHub Action, verdicts" },
];

/** True when `href` is the current section (a section owns its sub-paths). */
export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(href + "/");
}
