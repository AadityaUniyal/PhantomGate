import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/config";

// The fixed pages only. Package pages (/p/...) are endless and made on demand, so they are left out.
const PAGES: { path: string; priority: number; changeFrequency: "hourly" | "weekly" | "monthly" }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/check", priority: 0.9, changeFrequency: "monthly" },
  { path: "/dashboard", priority: 0.8, changeFrequency: "hourly" },
  { path: "/feed", priority: 0.7, changeFrequency: "hourly" },
  { path: "/packages", priority: 0.7, changeFrequency: "hourly" },
  { path: "/phantoms", priority: 0.7, changeFrequency: "hourly" },
  { path: "/research", priority: 0.8, changeFrequency: "monthly" },
  { path: "/docs", priority: 0.8, changeFrequency: "monthly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({ url: `${SITE_URL}${p.path}`, priority: p.priority, changeFrequency: p.changeFrequency }));
}
