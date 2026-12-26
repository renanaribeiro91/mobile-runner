import { useBrief } from '../../timing/hooks/use-brief';
import type { Saved } from '../types/saved-file.types';

/** What was saved lasts a few seconds on screen, like the other notices. */
export function useSaved() {
  return useBrief<Saved | null>(null, 10000);
}
