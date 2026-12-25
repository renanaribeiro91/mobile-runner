// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';

const TAP_MS = 20;
const LONG_PRESS_MS = 800;
const SWIPE_MS = 250;
const DRAG_MS = 400;
const DRAG_HOLD_MS = 150;
const MOVE_INTERVAL_MS = 16;
const unavailable = () => new RunnerError('OPERATION_UNSUPPORTED', { reason: 'O toque ao vivo não está disponível neste aparelho; o toque acontece ao soltar.' });
const TOUCH_ACTIONS = new Set(['tap', 'long_press', 'swipe', 'drag']);

/**
 * The touch events one gesture is, with the pause after each (pixels of the captured frame): a finger goes down, moves along the line at the pace of the display and lifts.
 * A `drag` waits one step before lifting so a list stops where it was dragged; a `swipe` lifts while moving, which is what makes a list fling.
 * @param {any} input
 * @returns {{ phase: 'down' | 'move' | 'up', x: number, y: number, waitMs: number }[]}
 */
export function touchPlan(input) {
  const at = (/** @type {'down' | 'move' | 'up'} */ phase, /** @type {number} */ x, /** @type {number} */ y, waitMs = 0) => ({ phase, x, y, waitMs });
  if (input.action === 'tap') return [at('down', input.x, input.y, TAP_MS), at('up', input.x, input.y)];
  if (input.action === 'long_press') return [at('down', input.x, input.y, input.durationMs ?? LONG_PRESS_MS), at('up', input.x, input.y)];
  const drag = input.action === 'drag';
  const duration = input.durationMs ?? (drag ? DRAG_MS : SWIPE_MS);
  const steps = Math.min(60, Math.max(4, Math.round(duration / MOVE_INTERVAL_MS)));
  const pause = Math.round(duration / steps);
  const along = (/** @type {number} */ step) => [Math.round(input.x + (input.x2 - input.x) * step / steps), Math.round(input.y + (input.y2 - input.y) * step / steps)];
  const moves = Array.from({ length: steps }, (_, index) => at('move', ...(/** @type {[number, number]} */ (along(index + 1))), index === steps - 1 && !drag ? 0 : pause));
  return [at('down', input.x, input.y, drag ? DRAG_HOLD_MS : 0), ...moves, at('up', input.x2, input.y2)];
}

/**
 * What an Android controller sends gestures through: the live touch injector when it works, `adb shell input` (`fallback`) when it cannot be had.
 * The first failure of the injector is told once through `report(reason)` and ends its use for this device; a gesture that failed before any event left goes to the fallback whole.
 * @param {{ injector: { touch: (phase: 'down' | 'move' | 'up' | 'cancel', x: number, y: number) => Promise<void> }, fallback: (action: any) => Promise<void>, report: (reason: string) => void, sleep: (ms: number) => Promise<unknown> }} deps
 */
export function createAndroidInput({ injector, fallback, report, sleep }) {
  let reason = '';
  const failed = (/** @type {any} */ error) => {
    if (reason) return;
    reason = String(error?.message ?? error ?? 'falhou');
    report(reason);
  };

  return {
    /** Whether live touch can still be used. */
    live: () => !reason,
    /** One gesture, in the shape `sendInput` takes. */
    async input(/** @type {any} */ action) {
      if (reason || !TOUCH_ACTIONS.has(action.action)) return fallback(action);
      let sent = 0;
      try {
        for (const { phase, x, y, waitMs } of touchPlan(action)) {
          await injector.touch(phase, x, y);
          sent++;
          if (waitMs) await sleep(waitMs);
        }
      } catch (error) {
        failed(error);
        if (!sent) return fallback(action);
        throw error;
      }
    },
    /** One event of a finger that follows the pointer. */
    async touch(/** @type {'down' | 'move' | 'up' | 'cancel'} */ phase, /** @type {number} */ x, /** @type {number} */ y) {
      if (reason) throw unavailable();
      try { await injector.touch(phase, x, y); } catch (error) {
        failed(error);
        throw unavailable();
      }
    },
  };
}
