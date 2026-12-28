// @ts-check
import { iphoneView } from '../../domain/identity/iphone/iphone-view.mjs';

/** @typedef {import('../../domain/mirroring/mirrored-phones.mjs').Phone} Phone */

/**
 * The iPhones with no cable the Mirroring page waits for: while it is open, each one that picks this computer on its own Screen Mirroring is told to the window, which shows it with no click here.
 * @param {{ receiver: import('../connection/wifi-iphone.mjs').Receiver, tell: (chosen: { deviceId: string, on: boolean }) => void }} deps
 */
export function createExpectedIphones({ receiver, tell }) {
  /** @type {Map<string, { name: string, stop: () => void }>} */
  const waiting = new Map();
  /** @type {Phone[]} */
  let seen = [];
  let expecting = false;
  const follow = () => {
    const wanted = new Map((expecting ? seen : []).filter(phone => phone.platform === 'ios' && phone.ready && iphoneView(phone) === 'wifi').map(phone => [phone.id, phone]));
    for (const [id, line] of waiting) if (wanted.get(id)?.name !== line.name) { line.stop(); waiting.delete(id); }
    for (const [id, { name }] of wanted) if (!waiting.has(id)) {
      let on = false;
      const say = (/** @type {boolean} */ now) => { on = now; tell({ deviceId: id, on }); };
      waiting.set(id, { name, ...receiver.watch(name, { onOpen: () => say(true), onFrame() {}, onEnd: () => say(false) }) });
      // It may have left while the page was closed.
      if (!on) say(false);
    }
  };
  return {
    /** @param {boolean} on */
    expect(on) { expecting = on; follow(); },
    /** The phones as they are now. @param {Phone[]} phones */
    see(phones) { seen = phones; follow(); },
  };
}
