/** The Argus pulse mark (sidebar, consent screen). */
export default function ArgusMark({ width = 22 }: { width?: number }) {
  return (
    <svg width={width} height={(width * 20) / 32} viewBox="0 0 32 20" fill="none" aria-hidden="true">
      <polyline points="0,10 6,10 8,2 10,18 12,6 14,10 20,10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="20" y1="10" x2="26" y2="10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" opacity="0.35" />
    </svg>
  );
}
