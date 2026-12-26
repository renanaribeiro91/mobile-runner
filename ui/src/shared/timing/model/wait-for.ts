import { STEP_MS } from '../constants/wait-for.constants.ts';

/** Waits until `ready` says yes; false when the time is over. */
export async function waitFor(ready: () => boolean, limitMs: number) {
  for (const end = Date.now() + limitMs; !ready(); await new Promise(resolve => setTimeout(resolve, STEP_MS))) if (Date.now() > end) return false;
  return true;
}
