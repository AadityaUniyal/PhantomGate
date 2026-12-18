export function Logo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <rect x="1.5" y="1.5" width="17" height="17" rx="4" fill="none" stroke="var(--accent)" strokeWidth="1.5" />
      <circle cx="10" cy="10" r="3.5" fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="2 2" />
    </svg>
  );
}
