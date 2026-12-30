/** Original Cinevyx mark: a film frame whose cut corner forms a play arrow. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="Cinevyx">
      <defs>
        <linearGradient id="cx-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9d8cff" />
          <stop offset="1" stopColor="#4fd1b0" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="url(#cx-logo)" />
      <path d="M21.5 10.2A8 8 0 1 0 21.5 21.8" fill="none" stroke="#0d0f14" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M15 12.4v7.2l6.2-3.6z" fill="#0d0f14" />
    </svg>
  );
}
