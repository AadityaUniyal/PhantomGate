"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, Check, CircleAlert, GitPullRequest, LayoutDashboard, Radio, Terminal as TerminalIcon } from "lucide-react";
import { Redacted } from "@/components/story";

type Tab = {
  id: string;
  label: string;
  Icon: typeof Check;
  title: string;
  points: string[];
  cta: { href: string; label: string };
  Visual: () => React.ReactElement;
};

const mono = "font-mono text-[13px] leading-6";

function Chip({ tone, children }: { tone: "safe" | "caution" | "block" | "phantom" | "muted"; children: React.ReactNode }) {
  const cls = {
    safe: "border-safe/40 text-safe",
    caution: "border-caution/40 text-caution",
    block: "border-block/40 text-block",
    phantom: "border-accent/50 text-accent",
    muted: "border-border-strong text-muted",
  }[tone];
  return <span className={`rounded-full border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wide ${cls}`}>{children}</span>;
}

function Window({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="spectral overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
          <span className="size-2.5 rounded-full bg-border-strong" />
        </span>
        <span className="ml-2 truncate text-[12px] text-muted">{title}</span>
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function CheckVisual() {
  const rows: [React.ReactNode, React.ReactNode][] = [
    [<Redacted key="r" chars={11} />, <Chip key="c" tone="phantom">phantom</Chip>],
    ["express", <Chip key="c" tone="muted">exists</Chip>],
    ["lodash", <Chip key="c" tone="muted">exists</Chip>],
    ["zod", <Chip key="c" tone="muted">exists</Chip>],
  ];
  return (
    <Window title="phantomgate.vercel.app/check">
      <div className="rounded-md border border-border bg-[var(--bg)] p-3 font-mono text-[12px] leading-5 text-muted">
        {'{ "dependencies": { "express": "^5", "lodash": "^4", "zod": "^4", … } }'}
      </div>
      <div className="mt-4 flex items-center gap-2 rounded-md border border-accent/40 bg-[var(--phantom-bg)] px-3 py-2 text-[13px]">
        <CircleAlert size={14} className="text-accent" aria-hidden="true" /> 1 of 4 packages does not exist
      </div>
      <ul className="mt-3 divide-y divide-border">
        {rows.map(([name, chip], i) => (
          <li key={i} className={`flex items-center justify-between py-2 ${mono}`}>
            <span>{name}</span>
            {chip}
          </li>
        ))}
      </ul>
    </Window>
  );
}

function CliVisual() {
  return (
    <Window title="terminal">
      <div className={mono}>
        <p>
          <span className="text-muted">$ </span>phantomgate check npm:<Redacted chars={11} />
        </p>
        <p className="mt-1">
          <Chip tone="phantom">phantom</Chip> <span className="text-muted">risk 100 · registry metadata</span>
        </p>
        <p className="text-muted">exit 1</p>
        <p className="mt-4">
          <span className="text-muted">$ </span>phantomgate scan requirements.txt package-lock.json
        </p>
        <p className="text-muted">findings most severe first, each with the file:line that declared it</p>
        <p className="text-muted">safe packages hidden unless --verbose</p>
      </div>
    </Window>
  );
}

function ActionVisual() {
  return (
    <div className="space-y-4">
      <Window title=".github/workflows/dependencies.yml">
        <pre className={`${mono} overflow-x-auto`}>
          {"on: pull_request\njobs:\n  phantomgate:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: AadityaUniyal/PhantomGate@"}
          <span className="text-accent">&lt;commit-sha&gt;</span>
          {"\n        with:\n          fail-on: block"}
        </pre>
      </Window>
      <div className="panel flex items-start gap-3 p-4">
        <GitPullRequest size={16} className="mt-0.5 shrink-0 text-block" aria-hidden="true" />
        <div className="text-[13px] leading-5">
          <p>
            <span className="font-semibold">phantomgate</span> <span className="text-block">— failing</span>
          </p>
          <p className="text-muted">
            package.json · annotation on the line that adds <Redacted chars={9} /> · only new dependencies checked
          </p>
        </div>
      </div>
    </div>
  );
}

function FeedVisual() {
  return (
    <Window title="Live feed">
      <ul className="space-y-3 text-[13px]">
        <li className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-block" aria-hidden="true" />
            npm · <Redacted chars={10} /> was registered
          </span>
          <Chip tone="block">alert</Chip>
        </li>
        <li className="flex items-center justify-between gap-3 text-muted">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-safe" aria-hidden="true" />
            Watch run · every watched name checked
          </span>
          <Chip tone="safe">ok</Chip>
        </li>
        <li className="flex items-center justify-between gap-3 text-muted">
          <span className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-safe" aria-hidden="true" />
            Watch run · every watched name checked
          </span>
          <Chip tone="safe">ok</Chip>
        </li>
      </ul>
      <p className="mt-4 text-[12px] text-muted">Illustration. The real feed has been quiet so far.</p>
    </Window>
  );
}

function OverviewVisual() {
  const bars = [1, 1, 1, 0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1];
  return (
    <Window title="Overview">
      <div className="grid grid-cols-3 gap-3">
        {["Invented names", "Being watched", "Registered"].map((l) => (
          <div key={l} className="rounded-md border border-border p-3">
            <div className="h-5 w-10 rounded bg-border-strong" aria-hidden="true" />
            <p className="mt-2 text-[11px] text-muted">{l}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[12px] text-muted">Watcher heartbeat · last 24 h</p>
      <div className="mt-2 flex h-10 items-end gap-[2px]" aria-hidden="true">
        {bars.map((b, i) => (
          <span key={i} className={`flex-1 rounded-sm ${b ? "h-full bg-safe/70" : "h-1 bg-border-strong"}`} />
        ))}
      </div>
      <p className="mt-3 text-[12px] text-muted">Gaps show missed runs, so you can see when the watcher fell behind.</p>
    </Window>
  );
}

const TABS: Tab[] = [
  {
    id: "check",
    label: "Check",
    Icon: Check,
    title: "Paste a manifest, see what's fake",
    points: [
      "Reads package.json, requirements lines and install commands.",
      "Up to 50 packages at once; no account needed.",
      "Plain names can be treated as npm or PyPI.",
    ],
    cta: { href: "/check", label: "Open Check" },
    Visual: CheckVisual,
  },
  {
    id: "cli",
    label: "CLI",
    Icon: TerminalIcon,
    title: "Gate installs in your terminal",
    points: [
      "check one name, or scan requirements, pyproject.toml, package.json and npm lockfiles.",
      "Exit 1 when a verdict reaches --fail-on, so scripts can stop.",
      "The service sees only a 5-character hash prefix, never the name you checked.",
    ],
    cta: { href: "/docs", label: "Read the CLI docs" },
    Visual: CliVisual,
  },
  {
    id: "action",
    label: "GitHub Action",
    Icon: GitPullRequest,
    title: "Fail pull requests that add a phantom",
    points: [
      "Checks only the dependencies a pull request adds, by default.",
      "Annotates the manifest line and writes a job summary.",
      "Choose the threshold: caution, block or phantom.",
    ],
    cta: { href: "/docs#action", label: "Set up the Action" },
    Visual: ActionVisual,
  },
  {
    id: "feed",
    label: "Live feed",
    Icon: Radio,
    title: "Know the moment a name is claimed",
    points: [
      "Every invented name is re-checked on PyPI and npm on a schedule.",
      "A registration becomes an alert in the feed.",
      "Names stay private; alerts show what happened, not what to type.",
    ],
    cta: { href: "/feed", label: "Open the feed" },
    Visual: FeedVisual,
  },
  {
    id: "overview",
    label: "Overview",
    Icon: LayoutDashboard,
    title: "The whole system on one screen",
    points: [
      "Live counts from the database.",
      "A heartbeat of watcher runs, gaps included.",
      "Registry and claim status split by ecosystem.",
    ],
    cta: { href: "/dashboard", label: "Open the app" },
    Visual: OverviewVisual,
  },
];

/** A tabbed walk through each part of the product, each tab linking to the real thing. */
export function ProductTour() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tab = TABS[active];

  function onKey(e: React.KeyboardEvent) {
    const last = TABS.length - 1;
    const next =
      e.key === "ArrowRight" ? (active === last ? 0 : active + 1)
      : e.key === "ArrowLeft" ? (active === 0 ? last : active - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label="Product tour" onKeyDown={onKey} className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-border [scrollbar-width:none]">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            id={`tour-tab-${t.id}`}
            aria-selected={active === i}
            aria-controls={`tour-panel-${t.id}`}
            tabIndex={active === i ? 0 : -1}
            onClick={() => setActive(i)}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-[14px] transition-colors ${
              active === i ? "border-accent text-text" : "border-transparent text-muted hover:text-text"
            }`}
          >
            <t.Icon size={15} strokeWidth={1.5} aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>
      <div
        key={tab.id}
        role="tabpanel"
        id={`tour-panel-${tab.id}`}
        aria-labelledby={`tour-tab-${tab.id}`}
        className="arrive grid items-start gap-8 pt-8 lg:grid-cols-[0.9fr_1.1fr]"
      >
        <div>
          <h3 className="text-[24px] font-semibold leading-8">{tab.title}</h3>
          <ul className="mt-4 space-y-3">
            {tab.points.map((p) => (
              <li key={p} className="flex gap-3 text-[15px] leading-6 text-muted">
                <Check size={16} className="mt-1 shrink-0 text-accent" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
          <Link href={tab.cta.href} className="mt-6 inline-flex items-center gap-1 text-[14px] text-accent hover:underline">
            {tab.cta.label} <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </Link>
        </div>
        <tab.Visual />
      </div>
    </div>
  );
}
