// @ts-check
const FAILURES = 3;
const WAIT_MS = 3000;
const FAILED_MS = 500;
const QUIET_MS = [0, 150, 400, 800, 1500, 2500];
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** @param {Buffer} data */
export function imageSize(data) {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  for (let at = 2; data.length > at + 9 && data[at] === 0xff;) {
    if (SOF.has(data[at + 1])) return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
    at += 2 + data.readUInt16BE(at + 2);
  }
  throw Object.assign(new Error(), { code: 'SCREENSHOT_FAILED' });
}

/**
 * A still screen is looked at less and less often (up to every 2.5 s); `wake` (after a touch or an action) makes the next look come at once and starts the fast pace again.
 * `interactive` says whether a touch on this picture is delivered: only while the device's control is on. @param {{ capture: () => Promise<Buffer>, emit: (frame: any) => void, wait?: (ms: number) => Promise<unknown>, interactive?: boolean }} deps
 */
export function startStillScreen({ capture, emit, interactive = true, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  let stopped = false;
  /** @type {(() => void) | undefined} */
  let wakeUp;
  let woken = false;
  void (async () => {
    /** @type {Buffer | null} */
    let last = null;
    /** @type {{ width: number, height: number } | null} */
    let size = null;
    let failures = 0, quiet = 0;
    while (!stopped) {
      let pause;
      try {
        const data = await capture();
        if (stopped) return;
        failures = 0;
        if (last?.equals(data)) quiet++;
        else {
          const found = imageSize(data);
          if (found.width !== size?.width || found.height !== size?.height) { size = found; emit({ kind: 'meta', width: found.width, height: found.height, codec: 'jpeg', interactive }); }
          emit({ kind: 'image', data });
          last = data; quiet = 0;
        }
        pause = QUIET_MS[Math.min(quiet, QUIET_MS.length - 1)];
      } catch (error) {
        const failure = /** @type {any} */ (error);
        if (stopped) return;
        if (failure?.details?.pending) { emit({ kind: 'wait', text: failure.details.reason }); pause = WAIT_MS; }
        else if (++failures >= FAILURES) { emit({ kind: 'end', reason: failure?.code ?? 'SCREENSHOT_FAILED', detail: failure?.details?.reason }); return; }
        else pause = FAILED_MS;
      }
      if (woken) { woken = false; quiet = 0; continue; }
      if (pause) await Promise.race([wait(pause), new Promise(resolve => { wakeUp = /** @type {() => void} */ (resolve); })]);
      if (woken) { woken = false; quiet = 0; }
    }
  })();
  return { stop() { stopped = true; wakeUp?.(); }, wake() { woken = true; wakeUp?.(); } };
}
