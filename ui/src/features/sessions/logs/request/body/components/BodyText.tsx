import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ROW, MAX_ROW_CHARS } from '../constants/request-detail.constants.ts';

/** Large text without a large page: only the lines in view exist in the DOM. */
export function BodyText({ text, label }: { text: string; label: string }) {
  const parent = useRef<HTMLElement>(null);
  const lines = text.split('\n');
  const virtualizer = useVirtualizer({ count: lines.length, getScrollElement: () => parent.current, estimateSize: () => ROW, overscan: 20 });
  // biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado.
  return <section ref={parent} className="request-body" aria-label={label} tabIndex={0} data-testid="request-body" style={{ height: lines.length * ROW }}>
    <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
      {virtualizer.getVirtualItems().map(row => <div key={row.key} className="request-line" style={{ transform: `translateY(${row.start}px)` }}>
        {lines[row.index].length > MAX_ROW_CHARS ? `${lines[row.index].slice(0, MAX_ROW_CHARS)}…` : lines[row.index]}</div>)}
    </div>
  </section>;
}
