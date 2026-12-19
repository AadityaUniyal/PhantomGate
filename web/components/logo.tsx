/** The mark: a boom barrier, the gate at an inspection post. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" aria-hidden="true" className="shrink-0">
      <rect x="0.75" y="0.75" width="20.5" height="20.5" rx="1.5" fill="var(--signal)" stroke="#16140f" strokeWidth="1.5" />
      <rect x="3.5" y="5" width="3" height="13" fill="#16140f" />
      <g>
        <rect x="6.5" y="8.5" width="12" height="4" fill="#16140f" />
        <path d="M9 8.5h2l-2 4H7zM13 8.5h2l-2 4h-2zM17 8.5h1.5v1.2L17.1 12.5H15z" fill="var(--signal)" />
      </g>
    </svg>
  );
}
