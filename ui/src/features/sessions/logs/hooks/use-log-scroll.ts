import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject, type WheelEvent } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Item } from '../model/log-model';
import type { Sort } from '../model/log-sort';

/** Text selected inside the list: it is being read or copied, so the list stays as it is. */
const selectionInside = (view: HTMLElement | null) => { const selection = getSelection(); return Boolean(view && selection && !selection.isCollapsed && selection.anchorNode && view.contains(selection.anchorNode)); };

const ROW_HEIGHT = 24;
/** Closer to the end than this is being at the end. */
const END_SLACK = 40;
/** A scroll this soon after a wheel, a key or a press was made by hand. */
const HAND_MS = 400;

type Options = { items: Item[]; visible: boolean; /** Whether the first read brought the whole window. */ complete: boolean; sorted: boolean; sort: Sort; reading: RefObject<() => boolean>; clearNew: () => void; showLatest: () => void };

/** Like a terminal: the list stays on the newest line until the person scrolls up to read, and never moves under their hand. */
export function useLogScroll({ items, visible, complete, sorted, sort, reading, clearNew, showLatest }: Options) {
  const [follow, setFollow] = useState(true);
  const parent = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const savedTop = useRef(0), lastTop = useRef(0), handAt = useRef(0);
  const followRef = useRef(true);
  // What the person is doing to the list decides whether it may change under their hand: lines that arrive meanwhile wait (and are counted) instead of moving the list.
  const touching = useRef({ pointer: false });
  const whole = useRef(complete);
  whole.current = complete;
  const virtualizer = useVirtualizer({ count: items.length, getScrollElement: () => parent.current, estimateSize: () => ROW_HEIGHT, overscan: 12, getItemKey: index => items[index].key });
  const totalSize = virtualizer.getTotalSize();
  // Reading: the pointer on the list, a text selection in it, or the list scrolled up. Then nothing scrolls by itself and nothing leaves the top.
  // Only a pointer that moves over the list is a hand (the click that opened the session leaves it there, still), and it holds nothing until the first lines are all in.
  const holding = () => (whole.current && touching.current.pointer) || selectionInside(parent.current);
  reading.current = () => holding() || !followRef.current;
  // Re-run when measured heights change the total: the first jump uses estimated row sizes.
  useEffect(() => { followRef.current = follow; if (follow) clearNew(); }, [follow, clearNew]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: holding lê só referências.
  useEffect(() => { if (visible && follow && !sorted && items.length && totalSize && !holding()) virtualizer.scrollToIndex(items.length - 1, { align: 'end' }); }, [visible, follow, sorted, items.length, totalSize, virtualizer]);
  // A hidden scroller loses its offset: it is kept on the way out and given back on the way in (the end, when following).
  useEffect(() => {
    if (!visible) { savedTop.current = lastTop.current; touching.current.pointer = false; return; }
    if (!follow && savedTop.current) parent.current?.scrollTo({ top: savedTop.current });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only coming back or leaving matters, not following changes.
  }, [visible]);
  // The header sits outside the scroller: its right edge gives way to the scrollbar the rows have.
  useEffect(() => {
    const view = parent.current; if (!view || !table.current) return;
    const box = table.current;
    const measure = () => box.style.setProperty('--log-scroll-w', `${view.offsetWidth - view.clientWidth}px`);
    measure();
    const watch = new ResizeObserver(measure); watch.observe(view);
    return () => watch.disconnect();
  }, [items.length > 0]);
  useEffect(() => { if (sorted) { setFollow(false); parent.current?.scrollTo({ top: 0 }); } else setFollow(true); }, [sorted, sort]);
  // Only a hand pauses following (wheel, keys, dragging the scrollbar): the list growing, shrinking or re-measuring rows moves the offset too, and that is no reason to stop.
  const byHand = () => { handAt.current = performance.now(); };
  function scrolled() {
    const node = parent.current; if (!node || sorted) return;
    const atEnd = node.scrollHeight - node.scrollTop - node.clientHeight < END_SLACK;
    if (atEnd) setFollow(true);
    else if (node.scrollTop < lastTop.current && performance.now() - handAt.current < HAND_MS) setFollow(false);
    lastTop.current = node.scrollTop;
  }
  const toEnd = useRef(() => {});
  toEnd.current = () => { if (items.length) virtualizer.scrollToIndex(items.length - 1, { align: 'end' }); };
  // Leaving the list while following goes back to the newest line, with what arrived meanwhile.
  // biome-ignore lint/correctness/useExhaustiveDependencies: holding lê só referências.
  const release = useCallback(() => { if (followRef.current && !holding()) { showLatest(); toEnd.current(); } }, [showLatest]);
  useEffect(() => { document.addEventListener('selectionchange', release); return () => document.removeEventListener('selectionchange', release); }, [release]);

  return {
    parent, table, virtualizer, totalSize, follow,
    goToEnd: () => { showLatest(); setFollow(true); },
    view: {
      onScroll: scrolled, onPointerDown: byHand,
      onWheel: (event: WheelEvent) => { if (event.deltaY < 0) byHand(); },
      onKeyDown: (event: KeyboardEvent) => { if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) byHand(); },
      onPointerMove: () => { touching.current.pointer = true; },
      onPointerLeave: () => { touching.current.pointer = false; release(); },
    },
  };
}
