/**
 * A deadline for work that can take as long as it needs while it shows progress: `touch()` on every sign of life, `onIdle` only after `ms` without one.
 * Nothing waits forever: `ceilingMs` (with `onCeiling`) is a generous total limit beside the silence limit, for a process that never stops writing.
 * Touching only stores the time, so heavy output costs nothing; the single silence timer re-arms for what is left of the silence.
 * @param {number} ms @param {() => void} onIdle @param {{ ceilingMs?: number, onCeiling?: () => void, now?: () => number }} [limits]
 */
export function createIdleDeadline(ms, onIdle, { ceilingMs, onCeiling, now = Date.now } = {}) {
  if (!Number.isSafeInteger(ms) || ms <= 0) throw new RangeError('IDLE_DEADLINE_INVALID');
  if (ceilingMs !== undefined && (!Number.isSafeInteger(ceilingMs) || ceilingMs <= 0)) throw new RangeError('IDLE_DEADLINE_INVALID');
  let last = now();
  let timer;
  const arm = delay => { timer = setTimeout(() => { const quiet = now() - last; if (quiet >= ms) onIdle(); else arm(ms - quiet); }, delay); timer.unref?.(); };
  arm(ms);
  const ceiling = ceilingMs === undefined ? undefined : setTimeout(() => onCeiling?.(), ceilingMs);
  ceiling?.unref?.();
  return { touch() { last = now(); }, clear() { clearTimeout(timer); clearTimeout(ceiling); }, quietMs: () => now() - last };
}

/** The total limit beside every silence limit of a long operation: generous, but it exists. */
export const LONG_OPERATION_CEILING_MS = 60 * 60 * 1000;
