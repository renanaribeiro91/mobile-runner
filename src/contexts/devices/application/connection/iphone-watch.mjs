// @ts-check
import { iphoneView } from '../../domain/identity/iphone/iphone-view.mjs';
import { lostFrame, retryIn } from '../../domain/screen/picture/picture-retries.mjs';
import { CABLE_LOOK_MS } from './iphone-watch.constants.mjs';

/** @typedef {{ stop: () => void }} Stream */

/**
 * The screen of a session's iPhone without its control: by the cable when there is one, else over Wi-Fi. It follows the cable as it is plugged and pulled, and
 * a picture that drops is asked for again until `stop`.
 * @param {{ look: () => Promise<{ name: string, connection?: 'usb' | 'wifi' } | undefined>, cable: (name: string, emit: (frame: any) => void) => Stream,
 *   wifi: (name: string, emit: (frame: any) => void) => Stream, emit: (frame: any) => void, wait: (ms: number) => Promise<unknown> }} deps
 */
export function watchIphone({ look, cable, wifi, emit, wait }) {
  let stopped = false;
  /** @type {Stream | undefined} */
  let stream;
  let failures = 0, painted = false;
  /** Shows one picture until it ends, or until `until` says there is a better way. @param {(emit: (frame: any) => void) => Stream} open @param {() => Promise<boolean>} [until] */
  const show = (open, until) => new Promise(resolve => {
    let over = false;
    const finish = (/** @type {any} */ frame) => { if (over) return; over = true; stream?.stop(); resolve(frame); };
    stream = open(frame => { if (over || stopped) return; if (frame.kind === 'end') { finish(frame); return; } if (frame.kind === 'image' || frame.kind === 'h264') painted = true; emit(frame); });
    if (over) stream.stop();
    if (until) void (async () => { while (!over && !stopped) { await wait(CABLE_LOOK_MS); if (!over && !stopped && await until()) finish(undefined); } })();
  });
  void (async () => {
    while (!stopped) {
      const phone = await look().catch(() => undefined);
      if (stopped) return;
      const ended = !phone ? { reason: 'DEVICE_UNREACHABLE' }
        : iphoneView({ connection: phone.connection }) === 'cable' ? await show(send => cable(phone.name, send))
          : await show(send => wifi(phone.name, send), async () => (await look().catch(() => undefined))?.connection === 'usb');
      if (stopped) return;
      if (ended) { failures = painted ? 0 : failures + 1; painted = false; emit(lostFrame(failures, ended)); await wait(retryIn(failures)); }
    }
  })();
  return { stop() { stopped = true; stream?.stop(); } };
}
