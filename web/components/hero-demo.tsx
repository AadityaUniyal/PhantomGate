import { Bot, User } from "lucide-react";
import { Redacted } from "@/components/story";

/**
 * The opening scene: an assistant recommends a package, PhantomGate catches it.
 * The name is redacted on purpose — real invented names are never published.
 */
export function HeroDemo() {
  return (
    <figure className="panel overflow-hidden" aria-label="Example: an AI assistant recommends a package that does not exist">
      <div className="space-y-4 p-5">
        <Message who="you">How do I validate every row of a CSV upload in Node?</Message>
        <Message who="assistant">
          Use a dedicated validator. Install it with:
          <pre className="mt-2 rounded-md bg-surface-2 px-3 py-2 font-mono text-[13px]">
            npm install <Redacted chars={14} />
          </pre>
        </Message>
      </div>
      <div className="border-t border-border bg-bg/60 p-5 font-mono text-[13px] leading-5">
        <div>
          <span className="text-muted">$ </span>phantomgate check npm:<Redacted chars={14} />
        </div>
        <div className="arrive mt-2 font-semibold text-phantom">◌ PHANTOM  risk 100/100</div>
        <div className="mt-1 text-muted">  No package with this name exists on npm.</div>
        <div className="text-muted">  Anyone could register it. Do not install.</div>
      </div>
      <figcaption className="border-t border-border px-5 py-2.5 text-[12px] text-muted">
        Illustration built from a real harvest. The name is hidden: publishing it would invite someone to claim it.
      </figcaption>
    </figure>
  );
}

function Message({ who, children }: { who: "you" | "assistant"; children: React.ReactNode }) {
  const Icon = who === "you" ? User : Bot;
  return (
    <div className="flex gap-3">
      <span
        className={`grid size-7 shrink-0 place-items-center rounded-full ${
          who === "you" ? "bg-surface-2 text-muted" : "bg-[var(--phantom-bg)] text-accent"
        }`}
        aria-hidden="true"
      >
        <Icon size={14} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 text-[14px] leading-[22px]">
        <div className="text-[12px] text-muted">{who === "you" ? "You" : "AI assistant"}</div>
        <div className="mt-0.5">{children}</div>
      </div>
    </div>
  );
}
