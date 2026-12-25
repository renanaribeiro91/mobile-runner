// @ts-check
import { killTree } from './kill-tree.mjs';

/**
 * Ends a child, and everything it started, when `signal` stops the work; one started with the work already stopped ends at once.
 * @param {import('node:child_process').ChildProcess} child @param {AbortSignal | undefined} signal
 * @returns {{ kill: () => void, release: () => void }} `kill` ends it for any other reason; `release` lets go of the signal once the child is gone
 */
export function killOnAbort(child, signal) {
  const kill = () => { if (child.pid) killTree(child.pid).catch(() => {}); };
  signal?.addEventListener('abort', kill, { once: true });
  if (signal?.aborted) kill();
  return { kill, release: () => signal?.removeEventListener('abort', kill) };
}
