import { useState } from 'react';
import { ask } from '../../../shared/runner/model/runner';
import { explain } from '../../../shared/runner/model/runner-error';
import { cleaned, nothingCleaned } from '../model/cleaning';
import type { Result } from '../types/free-space.types';

/** Clears the groups the person confirmed and says how much came back and what stayed. */
export function useSpaceCleaning(onCleaned: () => void) {
  const [cleaning, setCleaning] = useState(nothingCleaned);
  async function clean(groups: string[]) {
    setCleaning({ ...nothingCleaned, busy: true });
    try { setCleaning(cleaned(await ask<Result>('cache.prune', { groups }))); onCleaned(); }
    catch (error) { setCleaning({ ...nothingCleaned, failures: [explain(error)] }); }
  }
  return { ...cleaning, clean };
}
