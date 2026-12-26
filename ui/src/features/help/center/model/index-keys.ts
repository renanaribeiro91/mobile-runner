import type { KeyboardEvent } from 'react';

/** The arrows, Home and End walk the list of guides. */
export function onIndexKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !(event.target instanceof HTMLButtonElement)) return;
  const entries = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-help-item]'));
  const current = entries.indexOf(event.target);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
    : (current + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
  entries[next]?.focus();
}
