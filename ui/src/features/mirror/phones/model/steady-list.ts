import { SETTLE_MS } from '../constants/phone-tile.constants.ts';
import type { Found } from '../types/use-phones.types';

/**
 * The list the person sees, told what each reading found. A phone that leaves keeps its place for a moment, so one that only blinked never moves; once it goes, only a reading that finds it brings it back.
 * Readings overlap: one that began before another already shown is old news and changes nothing.
 */
export function createSteadyList(now: () => number = Date.now) {
  const left = new Map<string, number>();
  let shown: Found | null = null, began = 0, newest = 0;
  return {
    begin: () => ++began,
    /** @returns what to show, and whether some phone still waits to leave; nothing for a reading that is too old. */
    take(reading: number, found: Found, settle = SETTLE_MS): { found: Found; leaving: boolean } | null {
      if (reading < newest) return null;
      newest = reading;
      for (const phone of found.phones) left.delete(phone.id);
      const missing = (shown?.phones ?? []).filter(phone => phone.ready && !found.phones.some(item => item.id === phone.id));
      for (const { id } of missing) if (!left.has(id)) left.set(id, now());
      const held = missing.filter(({ id }) => now() - (left.get(id) ?? 0) < settle);
      for (const phone of missing) if (!held.includes(phone)) left.delete(phone.id);
      shown = { ...found, phones: [...found.phones, ...held], saved: found.saved.filter(item => !held.some(phone => phone.id === item.id)) };
      return { found: shown, leaving: held.length > 0 };
    },
    /** The page was left: what it showed says nothing about when it comes back. */
    forget() { left.clear(); shown = null; newest = began + 1; },
  };
}
