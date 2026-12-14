/** Placeholder rows with the final layout's height, so nothing jumps when the content arrives. */
export function Skeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return <div role="status" className="skeleton"><span className="sr-only">{label}</span>
    {[...Array(rows).keys()].map(row => <span key={row} className="skeleton-row" aria-hidden="true" />)}</div>;
}
