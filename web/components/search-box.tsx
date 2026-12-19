"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { packagePath, parseRef } from "@/lib/names";

/** "pypi:requests" or "npm:@types/node" → the package report page. */
export function SearchBox({ large = false }: { large?: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const ref = parseRef(value);
    if ("error" in ref) {
      setError(ref.error);
      return;
    }
    setError(null);
    router.push(packagePath(ref.ecosystem, ref.name));
  }

  return (
    <form role="search" onSubmit={submit} className={large ? "w-full max-w-xl" : "relative"}>
      <label className="sr-only" htmlFor={`${errorId}-input`}>
        Look up a package, for example pypi:requests
      </label>
      <div
        className={`flex items-center gap-2 border bg-surface-1/80 backdrop-blur transition-[border-color,box-shadow] duration-[var(--dur-base)] focus-within:border-accent focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_18%,transparent)] ${
          error ? "border-block" : "border-border-strong"
        } ${large ? "h-14 rounded-xl pl-4 pr-1.5" : "h-9 rounded-lg px-3"}`}
      >
        <Search size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-muted" />
        <input
          id={`${errorId}-input`}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          placeholder={large ? "pypi:requests" : "Look up a package"}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`min-w-0 flex-1 bg-transparent font-mono outline-none placeholder:text-muted ${
            large ? "text-[16px]" : "w-44 text-[13px] lg:w-52"
          }`}
        />
        {large && (
          <button type="submit" className="btn-primary h-11 rounded-lg px-4 text-[14px] font-medium">
            Look up
          </button>
        )}
      </div>
      <p
        id={errorId}
        role="alert"
        className={`text-[13px] text-block ${large ? "mt-2" : "absolute right-0 top-full mt-1 rounded-md border border-border bg-surface-2 px-2 py-1"} ${
          error ? "" : "hidden"
        }`}
      >
        {error}
      </p>
    </form>
  );
}
