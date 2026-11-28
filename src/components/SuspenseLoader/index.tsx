export function SuspenseLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[320px] gap-4 p-8">
      {/* Animated blueprint linework skeleton */}
      <svg
        width="120"
        height="80"
        viewBox="0 0 120 80"
        fill="none"
        stroke="var(--ad-blue)"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="opacity-60"
        aria-hidden="true"
      >
        {/* Bar chart skeleton */}
        <rect x="10" y="40" width="12" height="30" rx="2" strokeDasharray="80" strokeDashoffset="80"
          style={{ animation: 'adDrawStroke 1.2s ease forwards 0.1s', strokeDashoffset: 80 }}/>
        <rect x="30" y="20" width="12" height="50" rx="2" strokeDasharray="100" strokeDashoffset="100"
          style={{ animation: 'adDrawStroke 1.2s ease forwards 0.3s', strokeDashoffset: 100 }}/>
        <rect x="50" y="30" width="12" height="40" rx="2" strokeDasharray="90" strokeDashoffset="90"
          style={{ animation: 'adDrawStroke 1.2s ease forwards 0.5s', strokeDashoffset: 90 }}/>
        <rect x="70" y="10" width="12" height="60" rx="2" strokeDasharray="110" strokeDashoffset="110"
          style={{ animation: 'adDrawStroke 1.2s ease forwards 0.7s', strokeDashoffset: 110 }}/>
        <rect x="90" y="25" width="12" height="45" rx="2" strokeDasharray="95" strokeDashoffset="95"
          style={{ animation: 'adDrawStroke 1.2s ease forwards 0.9s', strokeDashoffset: 95 }}/>
        {/* Baseline */}
        <path d="M4 70h112" strokeDasharray="120" strokeDashoffset="120"
          style={{ animation: 'adDrawStroke 0.8s ease forwards', strokeDashoffset: 120 }}/>
      </svg>
      <p className="artha-mono text-xs text-[var(--ad-ink)]/40 tracking-widest uppercase">{label}</p>
    </div>
  );
}
