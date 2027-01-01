import type { Found } from '../types/use-phones.types';

/** What was found, with the phones that could be mirrored a moment ago still in the list: one that only blinked never leaves it. */
export function stillLeaving(before: Found | null, now: Found): { found: Found; leaving: boolean } {
  const gone = (before?.phones ?? []).filter(phone => phone.ready && !now.phones.some(item => item.id === phone.id));
  return { found: { ...now, phones: [...now.phones, ...gone], saved: now.saved.filter(item => !gone.some(phone => phone.id === item.id)) }, leaving: gone.length > 0 };
}
