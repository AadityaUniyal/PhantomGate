"use client";

import { Bot, RotateCcw, ShieldAlert, User } from "lucide-react";
import { useEffect, useState } from "react";
import { Redacted } from "@/components/story";
import { Stamp } from "@/components/verdict";

const QUESTION = "How do I validate every row of a CSV upload in Node?";

// Scene timings in ms. Step 0 types the question; later steps reveal one beat each.
const BEATS = [0, 900, 1400, 1100, 900];
const LAST = BEATS.length;

/**
 * The opening scene as a short animation: an assistant recommends a package, the install is
 * checked first, and PhantomGate flags it. The name is redacted — real invented names are never published.
 */
export function HeroDemo() {
  const [typed, setTyped] = useState(0);
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setTyped(QUESTION.length);
      setStep(LAST);
      return;
    }
    setTyped(0);
    setStep(0);
    const timers: number[] = [];
    let i = 0;
    const tick = window.setInterval(() => {
      i += 2;
      setTyped(Math.min(i, QUESTION.length));
      if (i >= QUESTION.length) {
        window.clearInterval(tick);
        let at = 0;
        for (let s = 1; s <= LAST; s++) {
          at += BEATS[s - 1] || 700;
          timers.push(window.setTimeout(() => setStep(s), at));
        }
      }
    }, 28);
    return () => {
      window.clearInterval(tick);
      timers.forEach(window.clearTimeout);
    };
  }, [run]);

  const done = step >= LAST;

  return (
    <figure className="sheet relative overflow-hidden" aria-label="Animation: an AI assistant recommends a package that does not exist, and a PhantomGate check flags it before it is installed">
      <div className="flex items-center gap-3 border-b-[1.5px] border-ink px-4 py-2">
        <span className="label text-text">Exhibit A</span>
        <span className="label">a normal afternoon</span>
        <button
          type="button"
          onClick={() => setRun((r) => r + 1)}
          className={`label ml-auto inline-flex items-center gap-1 px-1.5 py-0.5 hover:text-text ${done ? "" : "invisible"}`}
          aria-label="Replay the animation"
        >
          <RotateCcw size={12} aria-hidden="true" /> Replay
        </button>
      </div>

      <div className="relative min-h-[168px] space-y-4 p-5" aria-live="off">
        {step >= 3 && (
          <Stamp level="phantom" animate className="absolute bottom-6 right-5 text-[22px]">
            Does not exist
          </Stamp>
        )}
        <Message who="you">
          {QUESTION.slice(0, typed)}
          {typed < QUESTION.length && <span className="ml-px inline-block h-4 w-[2px] translate-y-[3px] animate-pulse bg-text" aria-hidden="true" />}
        </Message>
        {step >= 1 && (
          <div className="arrive">
            <Message who="assistant">
              Use a dedicated validator. Install it with:
              <pre className="mt-2 border border-dashed border-border-strong bg-bg px-3 py-2 font-mono text-[13px]">
                npm install <Redacted chars={14} />
              </pre>
            </Message>
          </div>
        )}
      </div>

      <div className="min-h-[132px] border-t-[1.5px] border-ink bg-[#16140f] p-5 font-mono text-[13px] leading-5 text-[#ece6d8]">
        {step >= 2 && (
          <div className="arrive">
            <span className="text-[#aaa394]">$ </span>phantomgate check npm:<span className="[&>span]:bg-[#ece6d8]"><Redacted chars={14} /></span>
          </div>
        )}
        {step >= 3 && (
          <div className="arrive mt-2 flex items-center gap-2 font-semibold text-[#f5c400]">
            <ShieldAlert size={15} aria-hidden="true" /> ◌ PHANTOM · risk 100/100
          </div>
        )}
        {step >= 4 && (
          <div className="arrive mt-1 text-[#aaa394]">
            No package with this name exists on npm, and anyone could register it.
            <br />
            <span className="text-[#ece6d8]">Don&apos;t install it.</span> exit 1
          </div>
        )}
      </div>

      <figcaption className="border-t-[1.5px] border-ink px-5 py-2.5 text-[12px] text-muted">
        Built from a real harvest. The name is hidden: publishing it would invite someone to claim it.
      </figcaption>
    </figure>
  );
}

function Message({ who, children }: { who: "you" | "assistant"; children: React.ReactNode }) {
  const Icon = who === "you" ? User : Bot;
  return (
    <div className="flex gap-3">
      <span
        className={`grid size-7 shrink-0 place-items-center border-[1.5px] border-ink ${who === "you" ? "bg-surface-2 text-text" : "bg-signal text-on-signal"}`}
        aria-hidden="true"
      >
        <Icon size={14} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 text-[14px] leading-[22px]">
        <div className="label">{who === "you" ? "You" : "AI assistant"}</div>
        <div className="mt-0.5">{children}</div>
      </div>
    </div>
  );
}
