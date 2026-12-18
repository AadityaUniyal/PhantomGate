import { Activity, LayoutDashboard, Radio, ScanSearch, type LucideIcon } from "lucide-react";
import type { AppHref } from "@/lib/nav";

export const APP_ICONS: Record<AppHref, LucideIcon> = {
  "/dashboard": LayoutDashboard,
  "/feed": Radio,
  "/phantoms": Activity,
  "/check": ScanSearch,
};
