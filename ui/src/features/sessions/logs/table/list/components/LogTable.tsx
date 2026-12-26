import type { CSSProperties } from 'react';
import type { LogFilters } from '../../../filters/hooks/use-log-filters';
import type { useLogScroll } from '../hooks/use-log-scroll';
import { shortChannelLabels } from '../../../reading/constants/log-labels.constants';
import type { Item, Line } from '../../../reading/types/log-model.types';
import type { Sort } from '../../sort/types/log-sort.types';
import { LogItem } from '../../line/components/LogItem';
import { LogTableHead } from '../../sort/components/LogTableHead';

/** The lines on screen: only the rows in view are drawn, over a box as tall as all of them. */
export function LogTable({ items, scroll, filters, net, sort, onSort, visible, empty, hintId, picked, onOpen, onPick }: {
  items: Item[]; scroll: ReturnType<typeof useLogScroll>; filters: LogFilters; net: boolean; sort: Sort; onSort: (sort: Sort) => void; visible: boolean;
  /** What to say when there is no line to show; empty while it is still unknown. */
  empty: string; hintId: string; picked?: string; onOpen: (key: string, value: boolean) => void; onPick: (line: Line) => void;
}) {
  const originWidth = Math.max(4, ...filters.origins.map(value => shortChannelLabels[value]?.length ?? 0));
  return <div ref={scroll.table} className="log-table" data-net={net} style={{ '--log-origin': `calc(${originWidth}ch + 14px + var(--space-1) + var(--space-1))` } as CSSProperties}>
    {filters.present.levels.size > 0 && <LogTableHead net={net} sort={sort} onSort={onSort} />}
    {/* biome-ignore lint/a11y/noNoninteractiveTabindex: região rolável: precisa de foco para rolar pelo teclado. */}
    <div ref={scroll.parent} role="log" aria-live="off" aria-label="Logs da sessão" aria-describedby={hintId} tabIndex={0} data-testid="log-view" className="log-view" {...scroll.view}>
      {empty && <p className="log-empty">{empty}</p>}
      <div style={{ height: scroll.totalSize, position: 'relative' }}>
        {(visible ? scroll.virtualizer.getVirtualItems() : []).map(row => {
          const item = items[row.index];
          return <div key={row.key} data-index={row.index} ref={scroll.virtualizer.measureElement} className="log-row"
            style={{ transform: `translateY(${row.start}px)` }}>
            <LogItem item={item} needle={filters.needle} net={net} locked={filters.openAll} picked={item.kind === 'line' && picked === item.line.key} onOpen={onOpen} onPick={onPick} />
          </div>;
        })}
      </div>
    </div>
  </div>;
}
