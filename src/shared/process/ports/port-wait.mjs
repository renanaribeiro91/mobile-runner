// @ts-check
import { setTimeout as delay } from 'node:timers/promises';
import { portFree } from './ports.mjs';
import { LOOK_MS } from './port-wait.constants.mjs';

/** Waits for a port that is being let go; true as soon as it is free. @param {number} port @param {{ probe?: typeof portFree, waitMs: number, signal?: AbortSignal }} deps */
export async function portReleased(port, { probe = portFree, waitMs, signal }) {
  for (const end = Date.now() + waitMs; ;) {
    if (await probe(port)) return true;
    if (Date.now() >= end) return false;
    await delay(LOOK_MS, undefined, { signal });
  }
}
