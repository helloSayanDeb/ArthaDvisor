import Link from 'next/link';

export const metadata = { title: 'Page Not Found — ArthaDvisor' };

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--ad-paper)] artha-dots px-5 text-center">
      <div className="max-w-sm flex flex-col items-center gap-5">
        <div className="rounded-xl border border-[var(--ad-rule)] bg-[var(--ad-sheet)] px-6 py-4 w-full">
          <p className="artha-eyebrow text-[10px] mb-1">(404) // NOT FOUND</p>
          <svg
            viewBox="0 0 320 80"
            aria-hidden="true"
            className="w-full h-auto block mb-1"
          >
            <path
              d="M 20 60 L 60 20 L 100 50 L 140 30 L 180 45 L 220 10 L 260 35 L 300 20"
              fill="none"
              stroke="var(--ad-rule)"
              strokeWidth="1.2"
              strokeDasharray="3 4"
            />
            <text x="136" y="72" fill="var(--ad-muted)" fontSize="10" fontFamily="var(--font-ibm-plex-mono)" textAnchor="middle">
              ROUTE NOT CHARTED
            </text>
          </svg>
        </div>

        <div>
          <h1 className="artha-display text-4xl mb-2">404</h1>
          <p className="text-sm text-[var(--ad-graphite)] leading-relaxed">
            This route doesn&apos;t exist in the workbench. It may have been moved or mistyped.
          </p>
        </div>

        <div className="flex gap-3 flex-wrap justify-center">
          <Link href="/" className="artha-btn text-sm">
            ← Workbench Hub
          </Link>
          <Link href="/tools" className="artha-btn-outline text-sm">
            All 72 Tools
          </Link>
        </div>
      </div>
    </div>
  );
}
