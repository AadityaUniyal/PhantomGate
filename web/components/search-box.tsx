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
        className={`flex items-center gap-2 bg-surface-1 transition-shadow duration-[var(--dur-fast)] ${
          error ? "border-block" : "border-ink"
        } ${
          large
            ? "h-14 border-[1.5px] pl-4 pr-1.5 shadow-[4px_4px_0_var(--shadow-ink)] focus-within:shadow-[4px_4px_0_var(--signal)]"
            : "h-9 border px-3 focus-within:shadow-[2px_2px_0_var(--signal)]"
        }`}
      >
        <Search size={16} strokeWidth={2} aria-hidden="true" className="shrink-0 text-text" />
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
          className={`min-w-0 flex-1 bg-transparent font-mono outline-none placeholder:text-subtle ${
            large ? "text-[16px]" : "w-44 text-[13px] lg:w-52"
          }`}
        />
        {large && (
          <button type="submit" className="btn-primary h-10 px-4 text-[13px] uppercase tracking-[0.08em] shadow-none hover:shadow-none">
            Look up
          </button>
        )}
      </div>
      <p
        id={errorId}
        role="alert"
        className={`text-[13px] text-block ${large ? "mt-2" : "absolute right-0 top-full mt-1 border border-ink bg-surface-1 px-2 py-1"} ${
          error ? "" : "hidden"
        }`}
      >
        {error}
      </p>
    </form>
  );
}
