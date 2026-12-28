// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { FINGER } from '../../../../domain/screen/facts/screen-geometry.constants.mjs';
import { centerOf } from '../../../../domain/screen/facts/screen-geometry.mjs';
import { createFusedObserver } from '../../../control/fused-observation.mjs';
import { parseWdaSource } from '../../../../domain/screen/tree/sources/wda-tree.mjs';
import { problemState } from '../../../../domain/identity/state/device-states.mjs';
import { createBannerGuard } from '../alerts/ios-banner.mjs';
import { createIosTyping } from '../input/ios-typing.mjs';
import { alertNode } from '../alerts/ios-alert.mjs';
import { createIosGestures } from '../input/ios-gestures.mjs';
import { withUnlock } from '../device/ios-unlock.mjs';
import { ALERT_BUTTON, DRAG_HOLD_MS, DRAG_MOVE_MS, LONG_PRESS_S, NO_BUTTON, SWIPE_MS, TYPED_KEYS } from './ios-native.constants.mjs';

/** The refusal for a key the iPhone does not have (null when it has it): the Back button, for one. Raised without opening the automator. @param {string} key @param {boolean} physical */
export const iosKeyRefusal = (key, physical) => key === 'home' || (physical && (key === 'volumeup' || key === 'volumedown')) || Object.hasOwn(TYPED_KEYS, key) ? null
  : new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_BUTTON[/** @type {keyof typeof NO_BUTTON} */ (key)] ?? 'O iOS só aperta início, enter e apagar.' });

/**
 * Sees and drives an iOS Simulator through WebDriverAgent (`wda.ready()` answers with the client of the running agent). The tree comes from `/source`, whose
 * points become pixels by the screen scale, and the gestures go back in points. With `web` (the page of the app's WebView) the page's tree is placed inside the
 * WebView node, as on Android. WebKit has no input domain, so a gesture on the page is a native gesture at the element's place (see `withNativeGestures`).
 * `physical` is a real iPhone: it has volume buttons the agent can press (a Simulator does not).
 * `hand` is the finger that follows the person's, where this computer can put it on the screen by itself (a Simulator).
 * @param {{ wda: { ready: () => Promise<any>, state: () => string, reason: () => string, warm: () => void, failure?: () => any }, web?: any, capture?: () => Promise<string>,
 *   appId?: string, physical?: boolean, hand?: { touch: (phase: any, x: number, y: number) => Promise<void>, live: () => boolean }, sleep?: (ms: number) => Promise<void>, note?: (text: string, severity?: string) => void }} deps
 */
export function createIosNative({ wda, web, capture, appId, physical = false, hand, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), note }) {
  const { geometry, known, scaleOf, pointOf, pt, finger, glide } = createIosGestures();

  /** @type {any} */
  let aimed;
  /** The agent told once which app is under test: with a notification of another app on top, WDA would otherwise read the notification as the active app. */
  async function agent() {
    const client = await wda.ready();
    if (appId && aimed !== client) { aimed = client; await client.settings({ defaultActiveApplication: appId }).catch(() => { aimed = undefined; }); }
    return client;
  }

  /** @type {Promise<any> | undefined} */
  let alertRead;
  /** One alert request serves every reading that asks while it is on its way (the page-covered check and the tree read start together). */
  const readAlert = (/** @type {any} */ client) => alertRead ??= client.alert().catch(() => null).finally(() => { alertRead = undefined; });

  async function dump(/** @type {any} */ options) {
    const client = await agent();
    const [screen, source, active, alert] = await Promise.all([geometry(client), client.source(), client.activeApp().catch(() => ({ bundleId: '', name: '' })), readAlert(client)]);
    const tree = parseWdaSource(source, { scale: screen.scale, scope: options.scope, bundleId: active.bundleId });
    const elsewhere = appId && active.bundleId && active.bundleId !== appId;
    const seen = elsewhere ? { ...tree, partial: [{ part: 'app', reason: `outro app na frente: ${active.name || active.bundleId}` }] } : tree;
    return alert ? { ...seen, nodes: [...seen.nodes, alertNode(alert, seen.screen)] } : seen;
  }

  const placeOf = async (/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args = {}) => pt(await pointOf(client, entry, args), await scaleOf(client));
  const typing = createIosTyping({ placeOf, sleep });
  const banner = createBannerGuard({ appId, placeOf, sleep, screenOf: known });

  const observeFused = createFusedObserver({ readNative: dump, web, calibrate: true, scoped: true, covered: async () => wda.state() === 'ready' && Boolean(await readAlert(await wda.ready())), unavailable: reason => new RunnerError('WDA_UNAVAILABLE', { reason }) });

  const native = {
    observesWeb: Boolean(web),
    unsupported: { navigate: 'Abrir um endereço só funciona dentro de uma WebView que o Runner consegue ler; para abrir um link no aparelho use device_app com open_url.' },
    state: () => wda.state() === 'ready' ? 'ready' : wda.state() === 'failed' ? problemState(wda.failure?.()?.code ?? '') : 'preparing',
    problem: () => wda.failure?.()?.code ?? '',
    reason: () => wda.state() === 'ready' ? '' : wda.reason(),

    observe: (/** @type {any} */ options = {}) => observeFused(options),

    async tap(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      if (entry?.cls === ALERT_BUTTON) return client.alertTap(entry.name);
      const { x, y } = pt(await pointOf(client, entry, args), await scaleOf(client));
      await client.tap(x, y);
    },
    async long_press(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      const { x, y } = pt(await pointOf(client, entry, args), await scaleOf(client));
      await client.touchAndHold(x, y, (args.durationMs ?? LONG_PRESS_S * 1000) / 1000);
    },
    async clearOfBanner(/** @type {any} */ entry, /** @type {any} */ args) {
      if (appId && (entry || args.at)) await banner.clear(await agent(), entry, args);
    },
    async dismissKeyboard() { await (await wda.ready()).dismissKeyboard(); },
    type: async (/** @type {any} */ entry, /** @type {any} */ args) => typing.type(await wda.ready(), entry, args),
    async clear(/** @type {any} */ entry) {
      if (!entry) throw new RunnerError('ARGUMENT_INVALID');
      await typing.clear(await wda.ready(), entry);
    },
    scroll: async (/** @type {any} */ entry, /** @type {any} */ args) => glide(await wda.ready(), entry, args, FINGER[/** @type {keyof typeof FINGER} */ (args.direction)]),
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      if (!args.to || typeof args.to !== 'object') return glide(await wda.ready(), entry, args, args.direction);
      const client = await wda.ready();
      await finger(client, await pointOf(client, entry, args), args.to, { moveMs: args.durationMs ?? SWIPE_MS, path: args.path });
    },
    async drag(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      const to = args.toEntry ? centerOf(args.toEntry) : args.to && typeof args.to === 'object' ? args.to : null;
      if (!to) throw new RunnerError('ARGUMENT_INVALID');
      await finger(client, await pointOf(client, entry, args), to, { holdMs: args.durationMs ?? DRAG_HOLD_MS, moveMs: DRAG_MOVE_MS });
    },
    async press(/** @type {any} */ _entry, /** @type {any} */ args) {
      const refusal = iosKeyRefusal(args.key, physical);
      // A key the iPhone does not have is refused before the automator is asked for: refusing must never start it.
      if (refusal) throw refusal;
      const volume = physical && (args.key === 'volumeup' || args.key === 'volumedown');
      const client = await wda.ready();
      if (args.key === 'home') return client.pressButton('home');
      if (volume) return client.pressButton(args.key === 'volumeup' ? 'volumeUp' : 'volumeDown');
      return client.keys(TYPED_KEYS[/** @type {keyof typeof TYPED_KEYS} */ (args.key)]);
    },
    ...(capture ? { screenshot: capture } : {}),
    ...(hand ? { touch: hand.touch, liveTouch: hand.live } : {}),
  };
  return withUnlock(native, wda, note, sleep);
}

/**
 * The page's adapter on iOS: it reads the page (observe, address, navigation) over the Web Inspector, but WebKit has no input domain, so every gesture
 * on a page element is the native gesture at the element's place on the screen (the element's rect is already in screen pixels in the fused tree): `onScreen` says so.
 * @param {any} page the page adapter (`createCdpPage`) @param {any} native the adapter of the device
 */
export function withNativeGestures(page, native) {
  const { tap, long_press, type, clear, scroll, swipe, drag } = native;
  return { ...page, onScreen: true, tap, long_press, type, clear, scroll, swipe, drag };
}
