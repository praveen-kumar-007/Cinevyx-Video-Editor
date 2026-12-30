/** Original Cinevyx mark: a "C" wrapped around a play arrow, with two film perforations. Same drawing as apps/web/public/icon.svg. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Cinevyx">
      <defs>
        <linearGradient id="cx-logo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#a996ff" />
          <stop offset=".55" stopColor="#7f8dff" />
          <stop offset="1" stopColor="#3fd6b4" />
        </linearGradient>
        <linearGradient id="cx-logo-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".28" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#cx-logo)" />
      <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#cx-logo-shine)" />
      <path d="M44.5 19.2A17 17 0 1 0 44.5 44.8" fill="none" stroke="#0d0f14" strokeWidth="6.4" strokeLinecap="round" />
      <path d="M29 23.6v16.8a1.6 1.6 0 0 0 2.4 1.4l14.200-8.400a1.600 1.600 0 0 0 0-2.800l-14.200-8.400a1.600 1.600 0 0 0-2.400 1.400z" fill="#0d0f14" />
      <circle cx="50" cy="14" r="2.6" fill="#0d0f14" opacity=".55" />
      <circle cx="50" cy="50" r="2.600" fill="#0d0f14" opacity=".55" />
    </svg>
  );
}
