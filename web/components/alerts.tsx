import { OctagonX, Info, TriangleAlert } from "lucide-react";
import type { Alert, Severity } from "@/lib/types";
import { PackageName, Time } from "./ui";

export const SEVERITY: Record<Severity, { label: string; Icon: typeof Info; text: string; border: string }> = {
  critical: { label: "Critical", Icon: OctagonX, text: "text-block", border: "border-l-block" },
  warning: { label: "Warning", Icon: TriangleAlert, text: "text-caution", border: "border-l-caution" },
  info: { label: "Info", Icon: Info, text: "text-muted", border: "border-l-border-strong" },
};

export const KIND_LABEL: Record<string, string> = {
  phantom_registered: "AI-invented name registered",
  verdict_block: "Malicious code found",
};

export function AlertRow({ alert, fresh = false }: { alert: Alert; fresh?: boolean }) {
  const s = SEVERITY[alert.severity] ?? SEVERITY.info;
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-l-2 border-b-border px-4 py-3 ${s.border} ${fresh ? "arrive" : ""}`}>
      <span className={`inline-flex w-24 items-center gap-1.5 text-[13px] font-medium ${s.text}`}>
        <s.Icon size={14} strokeWidth={1.75} aria-hidden="true" />
        {s.label}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px]">{KIND_LABEL[alert.kind] ?? alert.kind}</span>
        {alert.package ? (
          <span className="text-[14px]">
            <PackageName ecosystem={alert.package.ecosystem} name={alert.package.name} />
          </span>
        ) : (
          <span className="text-[13px] text-muted">{alert.title}</span>
        )}
      </span>
      <span className="text-[13px] text-muted">
        <Time iso={alert.created_at} />
      </span>
    </li>
  );
}
