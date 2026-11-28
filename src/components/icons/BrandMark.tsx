export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="6" fill="var(--ad-blue-fill)" />
      <path d="M6.5 21.5L14 7.5l7.5 14" stroke="#FFFFFF" strokeWidth="1.9" strokeLinejoin="round" />
      <path d="M9.5 16.5h9" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
