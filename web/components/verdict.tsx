import { CircleCheck, CircleDashed, CircleHelp, OctagonX, TriangleAlert, type LucideIcon } from "lucide-react";
import type { Level } from "@/lib/types";

// Colour never carries meaning alone: every verdict has an icon and a text label too.
export const LEVELS: Record<Level, { label: string; Icon: LucideIcon; text: string; bg: string; fill: string }> = {
  safe: { label: "Safe", Icon: CircleCheck, text: "text-safe", bg: "bg-[var(--safe-bg)]", fill: "bg-safe" },
  caution: { label: "Caution", Icon: TriangleAlert, text: "text-caution", bg: "bg-[var(--caution-bg)]", fill: "bg-caution" },
  block: { label: "Block", Icon: OctagonX, text: "text-block", bg: "bg-[var(--block-bg)]", fill: "bg-block" },
  phantom: { label: "Phantom", Icon: CircleDashed, text: "text-phantom", bg: "bg-[var(--phantom-bg)]", fill: "bg-phantom" },
  unknown: { label: "Unknown", Icon: CircleHelp, text: "text-unknown", bg: "bg-[var(--unknown-bg)]", fill: "bg-unknown" },
};

export function VerdictBadge({ level, size = "md" }: { level: Level; size?: "sm" | "md" | "lg" }) {
  const l = LEVELS[level];
  const dims = { sm: "h-6 px-2 text-[12px] gap-1", md: "h-7 px-2.5 text-[13px] gap-1.5", lg: "h-9 px-3.5 text-[15px] gap-2" }[size];
  return (
    <span className={`inline-flex items-center rounded-full font-medium ${dims} ${l.text} ${l.bg}`}>
      <l.Icon size={size === "lg" ? 18 : 14} strokeWidth={1.75} aria-hidden="true" />
      {l.label}
    </span>
  );
}

/** Segmented 0–100 bar with ticks at the caution (30) and block (70) thresholds. */
export function RiskMeter({ score, level }: { score: number; level: Level }) {
  const clamped = Math.max(0, Math.min(100, score));
  const segments = 20;
  const filled = Math.round((clamped / 100) * segments);
  return (
    <div>
      <div
        role="meter"
        aria-label="Risk score"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamped)}
        aria-valuetext={`${Math.round(clamped)} out of 100`}
        className="relative flex gap-[3px]"
      >
        {Array.from({ length: segments }, (_, i) => (
          <span
            key={i}
            className={`h-2.5 flex-1 rounded-[2px] ${i < filled ? LEVELS[level].fill : "bg-surface-2"}`}
          />
        ))}
      </div>
      <div className="relative mt-1.5 h-4 font-mono text-[12px] text-muted tabular" aria-hidden="true">
        <span className="absolute left-0">0</span>
        <span className="absolute left-[30%] -translate-x-1/2">30</span>
        <span className="absolute left-[70%] -translate-x-1/2">70</span>
        <span className="absolute right-0">100</span>
      </div>
    </div>
  );
}
