"use client";

import { useEffect, useRef, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ATTACK, GATE, Redacted } from "@/components/story";

/** One illustrated scene per link of the attack chain. Illustrations only: no real names, no real payloads. */
function Scene({ step }: { step: number }) {
  const line = "font-mono text-[13px] leading-6";
  switch (step) {
    case 0:
      return (
        <div className="space-y-3">
          <p className="text-[13px] text-muted">You</p>
          <p className="text-[15px]">Parse this odd date format in Node?</p>
          <p className="pt-2 text-[13px] text-muted">AI assistant</p>
          <p className="text-[15px]">
            Sure. There is a package for exactly that: <Redacted chars={12} />
          </p>
        </div>
      );
    case 1:
      return (
        <div className={line}>
          <p className="text-muted">registry lookup</p>
          <p>
            <Redacted chars={12} /> <span className="text-safe">→ 404, name is free</span>
          </p>
          <p className="mt-3 text-muted">a few minutes later</p>
          <p>
            <Redacted chars={12} /> <span className="text-block">→ v0.0.1 published</span>
          </p>
          <p className="text-muted">owner: an account created today</p>
        </div>
      );
    case 2:
      return (
        <div className={line}>
          <p>
            <span className="text-muted">$ </span>npm install <Redacted chars={12} />
          </p>
          <p className="text-muted">added 1 package in 2s</p>
          <p className="mt-3 text-muted"># the developer — or an agent with a shell — did exactly what they were told</p>
        </div>
      );
    default:
      return (
        <div className={line}>
          <p className="text-muted">&gt; postinstall</p>
          <p className="text-block">reads environment variables, tokens, SSH keys…</p>
          <p className="text-block">sends them to a server the author controls</p>
          <p className="mt-3 text-muted"># it ran during install, before any code was imported</p>
        </div>
      );
  }
}

function Panel({ step }: { step: number }) {
  const a = ATTACK[step];
  const g = GATE[step];
  return (
    <div className="spectral overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-5 py-3">
        <span className="flex items-center gap-2 text-[13px]">
          <a.Icon size={15} strokeWidth={1.5} className="text-block" aria-hidden="true" />
          {a.title}
        </span>
        <span className="font-mono text-[12px] tabular text-muted">attack · {step + 1}/4</span>
      </div>
      <div key={step} className="arrive min-h-[168px] px-5 py-5">
        <Scene step={step} />
      </div>
      <div className="flex gap-3 border-t border-accent/40 bg-[var(--phantom-bg)] px-5 py-4">
        <ShieldCheck size={16} strokeWidth={1.5} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <p className="text-[14px] leading-[22px]">
          <span className="font-semibold text-accent">{g.name}.</span> <span className="text-text/90">{g.body}</span>
        </p>
      </div>
    </div>
  );
}

/**
 * The attack chain told one link at a time. On wide screens the scene stays pinned while the
 * steps scroll past; on small screens each step carries its own scene.
 */
export function ScrollStory() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
        }
      },
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr]">
      <ol className="space-y-10 lg:space-y-0">
        {ATTACK.map((a, i) => (
          <li
            key={a.title}
            ref={(el) => {
              refs.current[i] = el;
            }}
            data-step={i}
            className="lg:flex lg:min-h-[60vh] lg:flex-col lg:justify-center"
          >
            <div
              className={`border-l-2 pl-5 transition-colors duration-300 ${
                active === i ? "border-accent" : "border-border lg:opacity-50"
              }`}
            >
              <p className="font-mono text-[12px] tabular text-muted">0{i + 1} / 04</p>
              <h3 className="mt-1 text-[22px] font-semibold leading-8">{a.title}</h3>
              <p className="mt-2 max-w-md text-[16px] leading-7 text-muted">{a.body}</p>
              <p className="mt-3 text-[13px] text-muted">
                Stopped by <span className="text-accent">{GATE[i].name}</span> · {GATE[i].status}
              </p>
            </div>
            <div className="mt-5 lg:hidden">
              <Panel step={i} />
            </div>
          </li>
        ))}
      </ol>
      <div className="hidden lg:block">
        <div className="sticky top-[calc(50vh-150px)]">
          <Panel step={active} />
          <div className="mt-4 flex justify-center gap-2" aria-hidden="true">
            {ATTACK.map((a, i) => (
              <span
                key={a.title}
                className={`h-1.5 rounded-full transition-all duration-300 ${active === i ? "w-6 bg-accent" : "w-1.5 bg-border-strong"}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
