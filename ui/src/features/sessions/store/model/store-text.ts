import type { Entry } from '../types/store.types';

export const label = (entry: Entry) => entry.type === 'INIT' ? 'INIT' : (entry.action as { type?: string } | null)?.type ?? entry.type;
