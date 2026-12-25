// @ts-check
import { waitWhileLocked } from '../../connection/device-lock.mjs';
import { AGENT_LOCK_WAIT_MS } from '../../connection/device-lock.constants.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { FINGER } from '../../../domain/screen/screen-geometry.constants.mjs';
import { centerOf, glidePoints } from '../../../domain/screen/screen-geometry.mjs';
import { createFusedObserver } from '../../control/fused-observation.mjs';
import { parseWdaSource, toPoints } from '../../../domain/screen/wda-tree.mjs';
import { problemState } from '../../../domain/identity/device-states.mjs';
import { createBannerGuard } from './ios-banner.mjs';
import { createIosTyping } from './ios-typing.mjs';
import { ALERT_BUTTON, DRAG_HOLD_MS, DRAG_MOVE_MS, EDGE, EDGE_RISE, LONG_PRESS_S, NO_BUTTON, SWIPE_MS, TYPED_KEYS } from './ios-native.constants.mjs';
import { GUARDED } from './ios-native.constants.mjs';

/** The system alert is not in the app's tree: it is placed in the middle of the screen with its buttons stacked, and a button is pressed by its name (see `tap`). */
function alertNode(/** @type {{ text: string, buttons: string[] }} */ alert, /** @type {{ w: number, h: number }} */ screen) {
  const box = { x: Math.round(screen.w * 0.15), y: Math.round(screen.h * 0.35), w: Math.round(screen.w * 0.7), h: Math.round(screen.h * 0.3) };
  const rows = Math.max(alert.buttons.length, 1), top = box.y + Math.round(box.h * 0.4), row = Math.round(box.h * 0.6 / rows);
  const buttons = alert.buttons.map((name, at) => ({ role: 'button', name, rect: { x: box.x, y: top + at * row, w: box.w, h: row }, source: 'native', state: { system: true, dialog: true }, actions: ['tap'], cls: ALERT_BUTTON, children: [] }));
  return { role: 'dialog', name: alert.text || 'Alerta do sistema', rect: box, source: 'native', state: {}, actions: [], cls: 'SystemAlert', children: buttons };
}
/** The refusal for a key the iPhone does not have (null when it has it): the Back button, for one. Raised without opening the automator. @param {string} key @param {boolean} physical */
export const iosKeyRefusal = (key, physical) => key === 'home' || (physical && (key === 'volumeup' || key === 'volumedown')) || Object.hasOwn(TYPED_KEYS, key) ? null
  : new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_BUTTON[/** @type {keyof typeof NO_BUTTON} */ (key)] ?? 'O iOS só aperta início, enter e apagar.' });

/**
 * Sees and drives an iOS Simulator through WebDriverAgent (`wda.ready()` answers with the client of the running agent). The tree comes from `/source`, whose
 * points become pixels by the screen scale, and the gestures go back in points. With `web` (the page of the app's WebView) the page's tree is placed inside the
 * WebView node, as on Android. WebKit has no input domain, so a gesture on the page is a native gesture at the element's place (see `withNativeGestures`).
 * `physical` is a real iPhone: it has volume buttons the agent can press (a Simulator does not).
 * @param {{ wda: { ready: () => Promise<any>, state: () => string, reason: () => string, warm: () => void, failure?: () => any }, web?: any, capture?: () => Promise<string>,
 *   appId?: string, physical?: boolean, sleep?: (ms: number) => Promise<void>, note?: (text: string, severity?: string) => void }} deps
 */
export function createIosNative({ wda, web, capture, appId, physical = false, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), note }) {
  /** @type {{ scale: number, w: number, h: number } | undefined} */
  let screenInfo;

  /** @type {any} */
  let aimed;
  /** The agent told once which app is under test: with a notification of another app on top, WDA would otherwise read the notification as the active app. */
  async function agent() {
    const client = await wda.ready();
    if (appId && aimed !== client) { aimed = client; await client.settings({ defaultActiveApplication: appId }).catch(() => { aimed = undefined; }); }
    return client;
  }

  async function geometry(/** @type {any} */ client) {
    screenInfo = await client.screen();
    return screenInfo;
  }
  /** @type {Promise<any> | undefined} */
  let alertRead;
  /** One alert request serves every reading that asks while it is on its way (the page-covered check and the tree read start together). */
  const readAlert = (/** @type {any} */ client) => alertRead ??= client.alert().catch(() => null).finally(() => { alertRead = undefined; });
  const scaleOf = async (/** @type {any} */ client) => (screenInfo ?? await geometry(client)).scale;

  async function dump(/** @type {any} */ options) {
    const client = await agent();
    const [screen, source, active, alert] = await Promise.all([geometry(client), client.source(), client.activeApp().catch(() => ({ bundleId: '', name: '' })), readAlert(client)]);
    const tree = parseWdaSource(source, { scale: screen.scale, scope: options.scope, bundleId: active.bundleId });
    const elsewhere = appId && active.bundleId && active.bundleId !== appId;
    const seen = elsewhere ? { ...tree, partial: [{ part: 'app', reason: `outro app na frente: ${active.name || active.bundleId}` }] } : tree;
    return alert ? { ...seen, nodes: [...seen.nodes, alertNode(alert, seen.screen)] } : seen;
  }

  async function pointOf(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    const info = screenInfo ?? await geometry(client);
    return { x: Math.round(info.w * info.scale / 2), y: Math.round(info.h * info.scale / 2) };
  }
  const pt = (/** @type {{ x: number, y: number }} */ point, /** @type {number} */ scale) => ({ x: toPoints(point.x, scale), y: toPoints(point.y, scale) });

  /** One finger from `from` to `to` (screen pixels) in `moveMs`, after resting `holdMs`; `path` (`{ x, y, t }` in pixels) is the person's own path and replaces the straight line. A rise from the bottom edge is the Home gesture. */
  async function finger(/** @type {any} */ client, /** @type {{ x: number, y: number }} */ from, /** @type {{ x: number, y: number }} */ to, /** @type {{ holdMs?: number, moveMs: number, path?: any }} */ { holdMs = 0, moveMs, path }) {
    const scale = await scaleOf(client);
    const info = screenInfo ?? await geometry(client);
    const points = Array.isArray(path) && path.length > 1 ? path : [{ ...from, t: 0 }, ...(holdMs ? [{ ...from, t: holdMs }] : []), { ...to, t: holdMs + moveMs }];
    const [first, last] = [points[0], points[points.length - 1]];
    const height = info.h * scale;
    const rise = first.y - last.y;
    if (first.y >= height * (1 - EDGE) && rise >= height * EDGE_RISE && Math.abs(last.x - first.x) < rise) return client.pressButton('home');
    return client.gesture(points.map((/** @type {any} */ point) => ({ ...pt(point, scale), t: point.t })));
  }

  async function glide(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger_) {
    const client = await wda.ready();
    const scale = await scaleOf(client);
    const info = screenInfo ?? await geometry(client);
    const size = entry ? { w: entry.rect.w, h: entry.rect.h } : { w: info.w * scale, h: info.h * scale };
    const path = glidePoints({ size, middle: await pointOf(client, entry, args), finger: finger_, amount: args.amount, screen: { w: info.w * scale, h: info.h * scale } });
    await client.gesture([{ ...pt({ x: path.x, y: path.y }, scale), t: 0 }, { ...pt({ x: path.x2, y: path.y2 }, scale), t: args.durationMs ?? SWIPE_MS }]);
  }

  const placeOf = async (/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args = {}) => pt(await pointOf(client, entry, args), await scaleOf(client));
  const typing = createIosTyping({ placeOf, sleep });
  const banner = createBannerGuard({ appId, placeOf, sleep, screenOf: async client => screenInfo ?? await geometry(client) });

  const observeFused = createFusedObserver({ readNative: dump, web, calibrate: true, covered: async () => wda.state() === 'ready' && Boolean(await readAlert(await wda.ready())), unavailable: reason => new RunnerError('WDA_UNAVAILABLE', { reason }) });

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
    scroll: (/** @type {any} */ entry, /** @type {any} */ args) => glide(entry, args, FINGER[/** @type {keyof typeof FINGER} */ (args.direction)]),
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      if (!args.to || typeof args.to !== 'object') return glide(entry, args, args.direction);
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
  };
  return withUnlock(native, wda, note, sleep);
}

/** A locked phone refuses every gesture: a failure is looked at once, the phone is unlocked when it has no passcode, and the action goes again; otherwise the person is told to unlock it and the action waits. */
function withUnlock(/** @type {any} */ native, /** @type {{ ready: () => Promise<any> }} */ wda, /** @type {((text: string, severity?: string) => void) | undefined} */ note, /** @type {(ms: number) => Promise<any>} */ sleep) {
  const locked = (/** @type {any} */ client) => client.locked().catch(() => false);
  const guarded = (/** @type {Function} */ work) => async (/** @type {any[]} */ ...args) => {
    try { return await work(...args); }
    catch (error) {
      if (['OPERATION_UNSUPPORTED', 'ARGUMENT_INVALID', 'STALE_REF'].includes(/** @type {any} */ (error)?.code)) throw error;
      const client = await wda.ready().catch(() => undefined);
      if (!client || !await locked(client)) throw error;
      await client.unlock().catch(() => {});
      if (await locked(client)) await waitWhileLocked(() => locked(client), { onLocked: () => note?.('O aparelho está bloqueado. Desbloqueie a tela: o agente continua sozinho.', 'warn'), limitMs: AGENT_LOCK_WAIT_MS, sleep });
      else note?.('Desbloqueou o aparelho');
      return work(...args);
    }
  };
  for (const op of GUARDED) if (typeof native[op] === 'function') native[op] = guarded(native[op]);
  return native;
}

/**
 * The page's adapter on iOS: it reads the page (observe, address, navigation) over the Web Inspector, but WebKit has no input domain, so every gesture
 * on a page element is the native gesture at the element's place on the screen (the element's rect is already in screen pixels in the fused tree).
 * @param {any} page the page adapter (`createCdpPage`) @param {any} native the adapter of the device
 */
export function withNativeGestures(page, native) {
  const { tap, long_press, type, clear, scroll, swipe, drag } = native;
  return { ...page, tap, long_press, type, clear, scroll, swipe, drag };
}
