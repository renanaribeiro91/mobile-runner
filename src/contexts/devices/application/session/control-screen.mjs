// @ts-check
import { POLL_MS, FRAME_INTERVAL_MS } from './control-screen.constants.mjs';

/**
 * The live screen of a device whose control takes time to open: while `source()` says it is still preparing (`details.pending`) the window is told what the person can do (nothing when it only has to wait: `details.quiet`), and it streams when the source answers.
 * A failure ends it with its cause. The deadline for the control to open is the device agent's own (it fails with its cause when it does not open), so there is no second one here.
 * While the control may not open at all (`details.otherWay`: it is silent, or the phone is locked), the phone is also looked at by `other`, which needs no control: the first picture that comes is shown, and the person is asked for nothing when it does.
 * @param {{ source: () => Promise<any>, stream: (options: any) => { stop: () => void }, emit: (frame: any) => void, other?: (emit: (frame: any) => void) => { stop: () => void }, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function startControlScreen({ source, stream, emit, other, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let stopped = false;
  /** @type {{ stop: () => void } | null} */
  let current = null;
  /** @type {{ stop: () => void } | null} */
  let beside = null;
  let besideShows = false;
  const leaveOther = () => { beside?.stop(); beside = null; besideShows = false; };
  function lookBeside() {
    if (beside || !other) return;
    const mine = beside = other(frame => {
      if (stopped || current || beside !== mine) return;
      if (frame.kind === 'end') { leaveOther(); return; }
      if (frame.kind === 'wait') { besideShows = false; return; }
      if (frame.kind === 'image') besideShows = true;
      emit(frame.kind === 'meta' ? { ...frame, viewOnly: true } : frame);
    });
  }
  void (async () => {
    while (!stopped) {
      try {
        const found = await source();
        if (!stopped) { leaveOther(); current = stream({ ...found, emit }); }
        return;
      } catch (error) {
        const failure = /** @type {any} */ (error);
        if (stopped) return;
        if (!failure?.details?.pending) { leaveOther(); emit({ kind: 'end', reason: failure?.code ?? 'WDA_UNAVAILABLE', detail: failure?.details?.reason }); return; }
        if (failure.details.otherWay) lookBeside(); else leaveOther();
        if (!failure.details.quiet && !besideShows) emit({ kind: 'wait', text: failure.details.reason });
        await wait(POLL_MS);
      }
    }
  })();
  return { stop() { stopped = true; current?.stop(); leaveOther(); } };
}

/**
 * Hands frames to the window, at most one JPEG image every `intervalMs`: images that arrive in between are replaced by the newest, so a window that falls behind is never sent a queue of old screens.
 * Every other frame (the size, the end, and H.264 data, which cannot lose a piece before its next keyframe) goes through at once, after the image that was waiting, so the order never changes.
 * @param {(frame: any) => void} post @param {{ intervalMs?: number, now?: () => number, setTimer?: typeof setTimeout, clearTimer?: typeof clearTimeout }} [options]
 */
export function latestImageFirst(post, { intervalMs = FRAME_INTERVAL_MS, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let latest = null, timer = null, lastAt = -Infinity;
  const flush = () => {
    clearTimer(timer); timer = null;
    if (!latest) return;
    const frame = latest;
    latest = null; lastAt = now();
    post(frame);
  };
  return Object.assign((/** @type {any} */ frame) => {
    if (frame.kind !== 'image') { flush(); post(frame); return; }
    latest = frame;
    if (timer) return;
    const wait = intervalMs - (now() - lastAt);
    if (wait <= 0) flush(); else { timer = setTimer(flush, wait); timer.unref?.(); }
  }, { stop() { clearTimer(timer); timer = null; latest = null; } });
}
