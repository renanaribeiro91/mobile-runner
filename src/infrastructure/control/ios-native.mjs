// @ts-check
import { RunnerError } from '../../domain/errors.mjs';
import { composeObservation, glidePoints } from '../../domain/device-tree.mjs';
import { parseWdaSource, toPoints } from '../../domain/wda-tree.mjs';
import { problemState } from '../../domain/device-states.mjs';

const KEYBOARD_MS = 400;
const LONG_PRESS_S = 1;
const DRAG_HOLD_S = 0.6;
const FINGER = { down: 'up', up: 'down', left: 'right', right: 'left' };
const NO_BUTTON = {
  back: 'O iOS não tem botão Voltar: toque no botão Voltar que o app mostra na tela.',
  apps: 'O iOS não tem uma tecla de apps recentes que o Runner consiga apertar.',
  volumeup: 'O Simulador do iOS não tem botões de volume: o WebDriverAgent só aperta início.',
  volumedown: 'O Simulador do iOS não tem botões de volume: o WebDriverAgent só aperta início.',
  tab: 'A tecla Tab só existe com teclado de hardware, e o Simulador do iOS usa o do software.',
};
const TYPED_KEYS = { enter: '\n', delete: '\b' };

/**
 * Sees and drives an iOS Simulator through WebDriverAgent (`wda.ready()` answers with the client of the running agent). The tree comes from `/source`, whose
 * points become pixels by the screen scale, and the gestures go back in points. With `web` (the page of the app's WebView) the page's tree is placed inside the
 * WebView node, as on Android. WebKit has no input domain, so a gesture on the page is a native gesture at the element's place (see `withNativeGestures`).
 * `physical` is a real iPhone: it has volume buttons the agent can press (a Simulator does not).
 * @param {{ wda: { ready: () => Promise<any>, state: () => string, reason: () => string, warm: () => void, failure?: () => any }, web?: any, capture?: () => Promise<string>,
 *   physical?: boolean, sleep?: (ms: number) => Promise<void> }} deps
 */
export function createIosNative({ wda, web, capture, physical = false, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  /** @type {{ scale: number, w: number, h: number } | undefined} */
  let screenInfo;

  async function geometry(/** @type {any} */ client) {
    screenInfo = await client.screen();
    return screenInfo;
  }
  const scaleOf = async (/** @type {any} */ client) => (screenInfo ?? await geometry(client)).scale;

  async function dump(/** @type {any} */ options) {
    const client = await wda.ready();
    const [screen, source, active] = await Promise.all([geometry(client), client.source(), client.activeApp().catch(() => ({ bundleId: '' }))]);
    return parseWdaSource(source, { scale: screen.scale, scope: options.scope, bundleId: active.bundleId });
  }

  const centerOf = (/** @type {any} */ entry) => ({ x: Math.round(entry.rect.x + entry.rect.w / 2), y: Math.round(entry.rect.y + entry.rect.h / 2) });
  async function pointOf(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    const info = screenInfo ?? await geometry(client);
    return { x: Math.round(info.w * info.scale / 2), y: Math.round(info.h * info.scale / 2) };
  }
  const pt = (/** @type {{ x: number, y: number }} */ point, /** @type {number} */ scale) => ({ x: toPoints(point.x, scale), y: toPoints(point.y, scale) });

  async function glide(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger, /** @type {number} */ hold) {
    const client = await wda.ready();
    const scale = await scaleOf(client);
    const info = screenInfo ?? await geometry(client);
    const size = entry ? { w: entry.rect.w, h: entry.rect.h } : { w: info.w * scale, h: info.h * scale };
    const path = glidePoints({ size, middle: await pointOf(client, entry, args), finger, amount: args.amount });
    await client.drag(pt({ x: path.x, y: path.y }, scale), pt({ x: path.x2, y: path.y2 }, scale), hold);
  }

  async function focus(/** @type {any} */ client, /** @type {any} */ entry) {
    if (!entry || entry.state?.focused) return;
    const { x, y } = pt(centerOf(entry), await scaleOf(client));
    await client.tap(x, y);
    await sleep(KEYBOARD_MS);
  }

  const native = {
    observesWeb: Boolean(web),
    unsupported: { navigate: 'Abrir um endereço só funciona dentro de uma WebView que o Runner consegue ler; para abrir um link no aparelho use device_app com open_url.' },
    state: () => wda.state() === 'ready' ? 'ready' : wda.state() === 'failed' ? problemState(wda.failure?.()?.code ?? '') : 'preparing',
    problem: () => wda.failure?.()?.code ?? '',
    reason: () => wda.failure?.() ? wda.reason() : '',

    async observe(/** @type {any} */ options = {}) {
      const missing = /** @type {{ part: string, reason: string }[]} */ ([]);
      const reasonOf = (/** @type {any} */ error) => error?.details?.reason ?? error?.code ?? 'falhou';
      let webMiss;
      const wantsPart = (/** @type {string} */ part) => !options.source || options.source.includes(part);
      const [nativeSeen, webSeen] = await Promise.all([
        wantsPart('native') || !web ? dump(options).catch(error => { missing.push({ part: 'native.tree', reason: reasonOf(error) }); return undefined; }) : undefined,
        web && wantsPart('web') ? web.observe(options).catch((/** @type {any} */ error) => { webMiss = { part: 'web.tree', reason: reasonOf(error) }; return undefined; }) : undefined,
      ]);
      if (!nativeSeen && !webSeen) throw new RunnerError('WDA_UNAVAILABLE', { reason: [...missing, ...(webMiss ? [webMiss] : [])].map(item => item.reason).join('; ') });
      return composeObservation({ nativeSeen, webSeen, webMiss, missing, calibrate: true });
    },

    async tap(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      const { x, y } = pt(await pointOf(client, entry, args), await scaleOf(client));
      await client.tap(x, y);
    },
    async long_press(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      const { x, y } = pt(await pointOf(client, entry, args), await scaleOf(client));
      await client.touchAndHold(x, y, (args.durationMs ?? LONG_PRESS_S * 1000) / 1000);
    },
    async dismissKeyboard() { await (await wda.ready()).dismissKeyboard(); },
    async type(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      await focus(client, entry);
      await client.keys(args.text);
    },
    async clear(/** @type {any} */ entry) {
      if (!entry) throw new RunnerError('ARGUMENT_INVALID');
      const client = await wda.ready();
      await focus(client, entry);
      await client.clearActive();
    },
    scroll: (/** @type {any} */ entry, /** @type {any} */ args) => glide(entry, args, FINGER[/** @type {keyof typeof FINGER} */ (args.direction)], 0),
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      if (!args.to || typeof args.to !== 'object') return glide(entry, args, args.direction, 0);
      const client = await wda.ready();
      const scale = await scaleOf(client);
      await client.drag(pt(await pointOf(client, entry, args), scale), pt(args.to, scale), 0);
    },
    async drag(/** @type {any} */ entry, /** @type {any} */ args) {
      const client = await wda.ready();
      const scale = await scaleOf(client);
      const to = args.toEntry ? centerOf(args.toEntry) : args.to && typeof args.to === 'object' ? args.to : null;
      if (!to) throw new RunnerError('ARGUMENT_INVALID');
      await client.drag(pt(await pointOf(client, entry, args), scale), pt(to, scale), (args.durationMs ?? DRAG_HOLD_S * 1000) / 1000);
    },
    async press(/** @type {any} */ _entry, /** @type {any} */ args) {
      const client = await wda.ready();
      if (args.key === 'home') return client.pressButton('home');
      if (physical && (args.key === 'volumeup' || args.key === 'volumedown')) return client.pressButton(args.key === 'volumeup' ? 'volumeUp' : 'volumeDown');
      if (Object.hasOwn(TYPED_KEYS, args.key)) return client.keys(TYPED_KEYS[/** @type {keyof typeof TYPED_KEYS} */ (args.key)]);
      throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_BUTTON[/** @type {keyof typeof NO_BUTTON} */ (args.key)] ?? 'O iOS só aperta início, enter e apagar.' });
    },
    async rotate(/** @type {'portrait' | 'landscape'} */ orientation) {
      const client = await wda.ready();
      await client.setOrientation(orientation === 'landscape' ? 'LANDSCAPE' : 'PORTRAIT');
      screenInfo = undefined;
    },
    ...(capture ? { screenshot: capture } : {}),
  };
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
