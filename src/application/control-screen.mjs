// @ts-check
const POLL_MS = 3000;

/**
 * The live screen of a device whose control takes time to open: while `source()` says it is still preparing (`details.pending`) the window is told so, and it streams when the source answers.
 * A failure ends it with its cause. The deadline for the control to open is the device agent's own (it fails with its cause when it does not open), so there is no second one here.
 * @param {{ source: () => Promise<any>, stream: (options: any) => { stop: () => void }, emit: (frame: any) => void, wait?: (ms: number) => Promise<unknown> }} deps
 */
export function startControlScreen({ source, stream, emit, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let stopped = false;
  /** @type {{ stop: () => void } | null} */
  let current = null;
  void (async () => {
    while (!stopped) {
      try {
        const found = await source();
        if (!stopped) current = stream({ ...found, emit });
        return;
      } catch (error) {
        const failure = /** @type {any} */ (error);
        if (stopped) return;
        if (!failure?.details?.pending) { emit({ kind: 'end', reason: failure?.code ?? 'WDA_UNAVAILABLE', detail: failure?.details?.reason }); return; }
        emit({ kind: 'wait', text: failure.details.reason });
        await wait(POLL_MS);
      }
    }
  })();
  return { stop() { stopped = true; current?.stop(); } };
}
