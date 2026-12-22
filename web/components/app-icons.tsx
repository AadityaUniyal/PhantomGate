import { Activity, LayoutDashboard, PackageSearch, Radio, ScanSearch, type LucideIcon } from "lucide-react";
import type { AppHref } from "@/lib/nav";

export const APP_ICONS: Record<AppHref, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/feed": Radio,
  "/packages": PackageSearch,
  "/phantoms": Activity,
  "/check": ScanSearch,
};
