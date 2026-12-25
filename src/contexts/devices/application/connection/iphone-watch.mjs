// @ts-check
import { iphoneView } from '../../domain/identity/iphone-view.mjs';

const AGAIN_MS = 1500;
/** Over Wi-Fi the cable is looked for this often: plugging it in is all the person does. */
const CABLE_LOOK_MS = 5000;

/** @typedef {{ stop: () => void }} Stream */

/**
 * The screen of a session's iPhone without its control: by the cable when there is one, else by Apple's app. It follows the cable as it is plugged and pulled, and
 * a picture that drops is asked for again until `stop`.
 * @param {{ look: () => Promise<{ name: string, connection?: 'usb' | 'wifi' } | undefined>, cable: (name: string, emit: (frame: any) => void) => Stream,
 *   mirroring: (emit: (frame: any) => void) => Stream, emit: (frame: any) => void, explain: (reason: string, detail?: string) => string, wait: (ms: number) => Promise<unknown> }} deps
 */
export function watchIphone({ look, cable, mirroring, emit, explain, wait }) {
  let stopped = false;
  /** @type {Stream | undefined} */
  let stream;
  /** Shows one picture until it ends, or until `until` says there is a better way. @param {(emit: (frame: any) => void) => Stream} open @param {() => Promise<boolean>} [until] */
  const show = (open, until) => new Promise(resolve => {
    let over = false;
    const finish = (/** @type {any} */ frame) => { if (over) return; over = true; stream?.stop(); resolve(frame); };
    stream = open(frame => { if (over || stopped) return; if (frame.kind === 'end') finish(frame); else emit(frame); });
    if (over) stream.stop();
    if (until) void (async () => { while (!over && !stopped) { await wait(CABLE_LOOK_MS); if (!over && !stopped && await until()) finish(undefined); } })();
  });
  void (async () => {
    while (!stopped) {
      const phone = await look().catch(() => undefined);
      if (stopped) return;
      const ended = !phone ? { reason: 'DEVICE_UNREACHABLE' }
        : iphoneView({ connection: phone.connection, automatorOff: true }) === 'cable' ? await show(send => cable(phone.name, send))
          : await show(mirroring, async () => (await look().catch(() => undefined))?.connection === 'usb');
      if (stopped) return;
      if (ended) { emit({ kind: 'lost', text: explain(ended.reason, ended.detail) }); await wait(AGAIN_MS); }
    }
  })();
  return { stop() { stopped = true; stream?.stop(); } };
}
