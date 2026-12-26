// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { FINGER } from '../../../../domain/screen/facts/screen-geometry.constants.mjs';
import { centerOf, glidePoints } from '../../../../domain/screen/facts/screen-geometry.mjs';
import { createFusedObserver } from '../../../control/fused-observation.mjs';
import { createBannerGuard } from '../banner/android-banner.mjs';
import { createAndroidTree, treeUnavailable } from './android-tree.mjs';
import { KEYBOARD_MS } from './android-native.constants.mjs';

/**
 * Sees and drives an Android device through adb: the tree comes from `uiautomator dump` (nothing is installed on the device),
 * gestures from `adb shell input`. With `web` (the page connection of the app's WebView) the page's tree is placed inside the
 * WebView node and the adapter observes both, so one observation covers the native screen and the page.
 * `adb(args)` runs adb on this device and returns its output; `input(action)` sends one gesture; `touch(phase, x, y)` is one event of a finger that follows the person's,
 * and `liveTouch()` says whether it can still be had.
 * @param {{ adb: (args: string[], timeoutMs?: number) => Promise<string>, input: (action: any) => Promise<void>, touch?: (phase: any, x: number, y: number) => Promise<void>, liveTouch?: () => boolean, web?: any, capture?: () => Promise<string>,
 *   now?: () => number, sleep?: (ms: number) => Promise<void>, note?: (text: string, severity?: string) => void }} deps
 */
export function createAndroidNative({ adb, input: sendInput, touch, liveTouch, web, capture, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), note }) {
  const { dump, keyboardOnScreen, systemDialogInFront, screenSize, forgetWindows } = createAndroidTree({ adb, now, sleep, note });
  const input = (/** @type {any} */ action) => { forgetWindows(); return sendInput(action); };
  const pointOf = async (/** @type {any} */ entry, /** @type {any} */ args) => {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    const size = await screenSize();
    return { x: Math.round(size.w / 2), y: Math.round(size.h / 2) };
  };

  const banner = createBannerGuard({ adb, input, sleep });

  /** A finger movement across the container (or the screen): `finger` is where the finger goes, `amount` the share of the length. */
  async function glide(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger, /** @type {string} */ action) {
    const screen = await screenSize();
    const points = glidePoints({ size: entry ? { w: entry.rect.w, h: entry.rect.h } : screen, middle: await pointOf(entry, args), finger, amount: args.amount, screen });
    await input({ action, ...points, ...(args.durationMs ? { durationMs: args.durationMs } : {}) });
  }

  async function focus(/** @type {any} */ entry) {
    if (!entry || entry.state?.focused) return;
    const { x, y } = centerOf(entry);
    await input({ action: 'tap', x, y });
    await sleep(KEYBOARD_MS);
  }

  /** How many characters the field holds now: the fresh tree when it can be read (the same field, by position), else what the last observation saw. */
  async function textLength(/** @type {any} */ entry) {
    const same = (/** @type {any} */ node) => node.role === 'textbox' && ['x', 'y', 'w', 'h'].every(side => node.rect[side] === entry.rect[side]);
    const find = (/** @type {any[]} */ nodes) => { for (const node of nodes) { const found = same(node) ? node : find(node.children ?? []); if (found) return found; } return undefined; };
    const fresh = find((await dump().catch(() => undefined))?.nodes ?? []);
    return fresh ? (fresh.value ?? '').length : entry.size ?? 0;
  }

  // The keyboard is its own window that the tree does not list: it joins a full reading so that a touch under it is known before it is made.
  const observeFused = createFusedObserver({ readNative: dump, web, extra: keyboardOnScreen, covered: systemDialogInFront, unavailable: treeUnavailable });

  return {
    observesWeb: Boolean(web),
    unsupported: { navigate: 'Abrir um endereço só funciona dentro de uma WebView que o Runner consegue ler; no resto do aparelho, toque nos elementos.' },
    degraded: { observe: 'A árvore nativa vem do uiautomator do Android, que interrompe testes de instrumentação rodando no mesmo aparelho.' },
    state: () => 'ready',
    ...(touch ? { touch, liveTouch } : {}),

    observe: (/** @type {any} */ options = {}) => observeFused(options),
    /** Closes the keyboard (Back only closes it when it is up, and it is, or this is not asked). */
    async dismissKeyboard() { await input({ action: 'key', key: 'back' }); },

    async clearOfBanner(/** @type {any} */ entry, /** @type {any} */ args) {
      if (entry || args.at) await banner.clear(await pointOf(entry, args), await screenSize());
    },
    async tap(/** @type {any} */ entry, /** @type {any} */ args) { const { x, y } = await pointOf(entry, args); await input({ action: 'tap', x, y }); },
    async long_press(/** @type {any} */ entry, /** @type {any} */ args) { const { x, y } = await pointOf(entry, args); await input({ action: 'long_press', x, y, durationMs: args.durationMs }); },
    async type(/** @type {any} */ entry, /** @type {any} */ args) {
      if (!entry && web?.editable && await web.editable().catch(() => false)) return web.type(undefined, args);
      await focus(entry);
      await input({ action: 'text', text: args.text });
    },
    async clear(/** @type {any} */ entry) {
      if (!entry) throw new RunnerError('ARGUMENT_INVALID');
      await focus(entry);
      await input({ action: 'clear', length: await textLength(entry) });
    },
    scroll: (/** @type {any} */ entry, /** @type {any} */ args) => glide(entry, args, FINGER[/** @type {keyof typeof FINGER} */ (args.direction)], 'drag'),
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      if (!args.to || typeof args.to !== 'object') return glide(entry, args, args.direction, 'swipe');
      const from = await pointOf(entry, args);
      await input({ action: 'swipe', x: from.x, y: from.y, x2: args.to.x, y2: args.to.y, durationMs: args.durationMs });
    },
    async drag(/** @type {any} */ entry, /** @type {any} */ args) {
      const from = await pointOf(entry, args);
      const to = args.toEntry ? centerOf(args.toEntry) : args.to && typeof args.to === 'object' ? args.to : null;
      if (!to) throw new RunnerError('ARGUMENT_INVALID');
      await input({ action: 'drag', x: from.x, y: from.y, x2: to.x, y2: to.y, durationMs: args.durationMs });
    },
    async press(/** @type {any} */ _entry, /** @type {any} */ args) { await input({ action: 'key', key: args.key }); },
    ...(capture ? { screenshot: capture } : {}),
  };
}
