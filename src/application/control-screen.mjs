// @ts-check
import { CONTROL_PREPARE_MS } from '../domain/device-states.mjs';

const POLL_MS = 3000;

/**
 * The live screen of a device whose control takes time to open: while `source()` says it is still preparing (`details.pending`) the window is told so, and it streams when the source answers.
 * A failure ends it with its cause, and so does the control not opening within `prepareMs`, even when `source()` itself never answers: the person is never left waiting on a screen that will not come.
 * @param {{ source: () => Promise<any>, stream: (options: any) => { stop: () => void }, emit: (frame: any) => void, wait?: (ms: number) => Promise<unknown>, now?: () => number, prepareMs?: number }} deps
 */
export function startControlScreen({ source, stream, emit, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), now = Date.now, prepareMs = CONTROL_PREPARE_MS }) {
  let stopped = false;
  /** @type {{ stop: () => void } | null} */
  let current = null;
  const deadline = now() + prepareMs;
  const expired = Symbol('expired');
  /** @type {any} */ let timer;
  const late = new Promise(resolve => { timer = setTimeout(resolve, prepareMs, expired); });
  let reason;
  void (async () => {
    while (!stopped) {
      try {
        const found = await Promise.race([source(), late]);
        if (found === expired) { if (!stopped) emit({ kind: 'end', reason: 'CONTROL_NOT_READY', detail: reason }); return; }
        if (!stopped) current = stream({ ...found, emit });
        return;
      } catch (error) {
        const failure = /** @type {any} */ (error);
        if (stopped) return;
        if (!failure?.details?.pending) { emit({ kind: 'end', reason: failure?.code ?? 'WDA_UNAVAILABLE', detail: failure?.details?.reason }); return; }
        if (now() >= deadline) { emit({ kind: 'end', reason: 'CONTROL_NOT_READY', detail: failure.details.reason }); return; }
        reason = failure.details.reason;
        emit({ kind: 'wait', text: reason });
        await wait(POLL_MS);
      }
    }
  })().finally(() => clearTimeout(timer));
  return { stop() { stopped = true; clearTimeout(timer); current?.stop(); } };
}
