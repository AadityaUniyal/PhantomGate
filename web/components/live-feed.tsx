"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useMemo, useRef, useState } from "react";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/config";
import type { Alert, Severity } from "@/lib/types";
import { AlertRow, SEVERITY } from "./alerts";
import { EmptyState, LiveIndicator } from "./ui";

type Status = "connecting" | "live" | "offline";

let client: SupabaseClient | null = null;
function supabase() {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
  return client;
}

/** Alerts table that stays current over Supabase Realtime. */
export function LiveFeed({ initial }: { initial: Alert[] }) {
  const [alerts, setAlerts] = useState(initial);
  const [pending, setPending] = useState<Alert[]>([]);
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const [status, setStatus] = useState<Status>("connecting");
  const [severity, setSeverity] = useState<Severity | "all">("all");
  const [ecosystem, setEcosystem] = useState<"all" | "pypi" | "npm">("all");
  const listRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const sb = supabase();
    const channel = sb
      .channel("public:alerts")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "alerts" }, async (payload) => {
        const id = (payload.new as { id: number }).id;
        const { data } = await sb
          .from("alerts")
          .select("id,severity,kind,title,details,created_at,package:packages(ecosystem,name)")
          .eq("id", id)
          .single();
        if (!data) return;
        const alert = data as unknown as Alert;
        // Don't move content under someone who has scrolled down: offer the new rows instead.
        const top = listRef.current?.getBoundingClientRect().top ?? 0;
        if (top < 0) setPending((p) => [alert, ...p]);
        else show([alert]);
      })
      .subscribe((s) => setStatus(s === "SUBSCRIBED" ? "live" : s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED" ? "offline" : "connecting"));
    return () => {
      sb.removeChannel(channel);
    };
  }, []);

  function show(rows: Alert[]) {
    setAlerts((a) => [...rows, ...a.filter((x) => !rows.some((r) => r.id === x.id))]);
    setFresh(new Set(rows.map((r) => r.id)));
  }

  const visible = useMemo(
    () =>
      alerts.filter(
        (a) => (severity === "all" || a.severity === severity) && (ecosystem === "all" || a.package?.ecosystem === ecosystem),
      ),
    [alerts, severity, ecosystem],
  );

  return (
    <section ref={listRef} aria-labelledby="feed-heading">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 id="feed-heading" className="sr-only">
          Alerts
        </h2>
        {status === "live" ? (
          <LiveIndicator label="Live — new alerts appear here" />
        ) : (
          <span className="text-[13px] text-muted">{status === "connecting" ? "Connecting…" : "Live updates unavailable; refresh to update"}</span>
        )}
        <div className="ml-auto flex gap-2">
          <Select label="Severity" value={severity} onChange={(v) => setSeverity(v as Severity | "all")}
            options={[["all", "All severities"], ...(Object.keys(SEVERITY) as Severity[]).map((s) => [s, SEVERITY[s].label] as [string, string])]} />
          <Select label="Ecosystem" value={ecosystem} onChange={(v) => setEcosystem(v as "all" | "pypi" | "npm")}
            options={[["all", "All ecosystems"], ["pypi", "PyPI"], ["npm", "npm"]]} />
        </div>
      </div>

      {pending.length > 0 && (
        <button
          type="button"
          onClick={() => {
            show(pending);
            setPending([]);
            listRef.current?.scrollIntoView({ behavior: "smooth" });
          }}
          className="sticky top-16 z-10 mx-auto mb-3 block rounded-full bg-accent px-4 py-1.5 text-[13px] font-medium text-bg"
        >
          {pending.length} new {pending.length === 1 ? "alert" : "alerts"}
        </button>
      )}

      <div aria-live="polite" className="sr-only">
        {fresh.size > 0 ? `${fresh.size} new ${fresh.size === 1 ? "alert" : "alerts"}` : ""}
      </div>

      {visible.length > 0 ? (
        <ul className="panel overflow-hidden">
          {visible.map((a) => (
            <AlertRow key={a.id} alert={a} fresh={fresh.has(a.id)} />
          ))}
        </ul>
      ) : alerts.length > 0 ? (
        <EmptyState title="No alerts match these filters">Choose another severity or ecosystem.</EmptyState>
      ) : (
        <EmptyState title="No alerts yet">
          An alert is raised when someone registers a package name that AI models invented, or when analysis finds
          malicious install-time code. The watcher checks every 30 minutes; none of the watched names has been registered
          so far.
        </EmptyState>
      )}
    </section>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="text-[13px]">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 rounded-md border border-border-strong bg-surface-1 px-2 text-text"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
