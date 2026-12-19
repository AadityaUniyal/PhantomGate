/** The mark: a gate (the square) around a name that may not be there (the dashed circle). */
export function Logo({ size = 20, glow = false }: { size?: number; glow?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true"
      className={glow ? "drop-shadow-[0_0_6px_color-mix(in_srgb,var(--accent)_70%,transparent)]" : undefined}
    >
      <rect x="1.5" y="1.5" width="17" height="17" rx="4.5" fill="color-mix(in srgb, var(--accent) 12%, transparent)" stroke="var(--accent)" strokeWidth="1.5" />
      <circle
        cx="10"
        cy="10"
        r="3.5"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="1.5"
        strokeDasharray="2 2"
        className={glow ? "origin-center transition-transform duration-700 group-hover:rotate-90" : undefined}
      />
    </svg>
  );
}
