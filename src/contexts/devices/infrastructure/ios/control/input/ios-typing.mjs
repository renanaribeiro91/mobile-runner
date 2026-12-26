// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { KEYBOARD_MS, TYPED_LOOKS } from '../native/ios-native.constants.mjs';

/**
 * Typing on the iPhone: the field gets the keyboard, takes the text and is read again, because the automator answers the same when the text went nowhere.
 * `placeOf` gives where an element is, in points.
 * @param {{ placeOf: (client: any, entry: any) => Promise<{ x: number, y: number }>, sleep: (ms: number) => Promise<void> }} deps
 */
export function createIosTyping({ placeOf, sleep }) {
  /** Touches the field unless the keyboard is already in it; `again` touches it anyway. */
  async function focus(/** @type {any} */ client, /** @type {any} */ entry, again = false) {
    if (!entry) return;
    const { x, y } = await placeOf(client, entry);
    const { rect } = await client.activeField().catch(() => null) ?? {};
    if (!again && rect && x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height) return;
    await client.tap(x, y);
    await sleep(KEYBOARD_MS);
  }

  /** Types once and tells what became of the field: `taken`, `lost` (it shows what it had before) or `unknown` (it cannot be read). */
  async function attempt(/** @type {any} */ client, /** @type {string} */ text) {
    const field = await client.activeField().catch(() => null);
    const value = async () => field ? await client.fieldValue(field.id).catch(() => undefined) : undefined;
    const before = await value();
    await client.keys(text);
    if (before === undefined || !text) return 'unknown';
    let after = await value();
    for (let look = 0; after === before && look < TYPED_LOOKS; look++) { await sleep(KEYBOARD_MS); after = await value(); }
    return after === undefined ? 'unknown' : after === before ? 'lost' : 'taken';
  }

  return {
    /** Text that did not enter gets one more touch on the field and one more try; only then is it told. */
    async type(/** @type {any} */ client, /** @type {any} */ entry, /** @type {{ text: string }} */ { text }) {
      await focus(client, entry);
      let outcome = await attempt(client, text);
      if (outcome === 'lost' && entry) { await focus(client, entry, true); outcome = await attempt(client, text); }
      if (outcome === 'lost') throw new RunnerError('TYPE_NO_EFFECT');
      return outcome === 'unknown' ? { confirmado: false } : undefined;
    },
    async clear(/** @type {any} */ client, /** @type {any} */ entry) {
      await focus(client, entry);
      await client.clearActive();
    },
  };
}
