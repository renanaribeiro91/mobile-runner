// @ts-check
import { RunnerError } from '../../domain/errors.mjs';
import { composeObservation, glidePoints } from '../../domain/device-tree.mjs';
import { keyboardNode, parseUiDump } from '../../domain/ui-dump.mjs';

const DUMP_TIMEOUT_MS = 20000;
const DUMP_TARGETS = ['/dev/tty', '/dev/stdout'];
const RETRY_AFTER_IDLE_MS = 5000;
const KEYBOARD_MS = 400;
const REASONS = {
  IDLE: 'a tela nunca fica parada (animação ou vídeo) e o Android não entrega a árvore assim',
  NO_ROOT: 'o Android não entregou a árvore agora (tela em transição)',
  EMPTY: 'o aparelho devolveu uma resposta vazia no lugar da árvore',
  UNREACHABLE: 'o aparelho não respondeu ao pedido da árvore',
};
const FINGER = { down: 'up', up: 'down', left: 'right', right: 'left' };

/**
 * Sees and drives an Android device through adb: the tree comes from `uiautomator dump` (nothing is installed on the device),
 * gestures from `adb shell input`. With `web` (the page connection of the app's WebView) the page's tree is placed inside the
 * WebView node and the adapter observes both, so one observation covers the native screen and the page.
 * `adb(args)` runs adb on this device and returns its output; `input(action)` sends one gesture; `touch(phase, x, y)` is one event of a finger that follows the person's,
 * and `liveTouch()` says whether it can still be had.
 * @param {{ adb: (args: string[], timeoutMs?: number) => Promise<string>, input: (action: any) => Promise<void>, touch?: (phase: any, x: number, y: number) => Promise<void>, liveTouch?: () => boolean, web?: any, capture?: () => Promise<string>,
 *   now?: () => number, sleep?: (ms: number) => Promise<void> }} deps
 */
export function createAndroidNative({ adb, input, touch, liveTouch, web, capture, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  /** @type {{ w: number, h: number } | undefined} */
  let lastScreen;
  let blockedUntil = 0;
  let blockedBy = '';

  async function dump() {
    if (now() < blockedUntil) throw new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason: blockedBy });
    let parsed;
    for (const target of DUMP_TARGETS) {
      let output;
      try { output = await adb(['exec-out', 'uiautomator', 'dump', target], DUMP_TIMEOUT_MS); }
      catch { throw new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason: REASONS.UNREACHABLE }); }
      parsed = parseUiDump(output);
      if (parsed.error !== 'EMPTY') break;
    }
    if (parsed?.error || !parsed?.nodes?.length) {
      const reason = REASONS[/** @type {keyof typeof REASONS} */ (parsed?.error ?? 'EMPTY')];
      if (parsed?.error === 'IDLE') { blockedUntil = now() + RETRY_AFTER_IDLE_MS; blockedBy = reason; }
      throw new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason });
    }
    if (parsed.screen) lastScreen = parsed.screen;
    return parsed;
  }

  /** The keyboard's place while it is on screen: one adb call, never a failure of the observation. */
  async function keyboardOnScreen() {
    try { return keyboardNode(await adb(['shell', "dumpsys window | grep 'type=ime'"], 5000)); } catch { return undefined; }
  }

  async function screenSize() {
    if (lastScreen) return lastScreen;
    const sizes = [...(await adb(['shell', 'wm', 'size'])).matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)];
    const size = sizes.find(item => item[1] === 'Override') ?? sizes[0];
    if (!size) throw new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason: REASONS.UNREACHABLE });
    lastScreen = { w: Number(size[2]), h: Number(size[3]) };
    return lastScreen;
  }

  const centerOf = (/** @type {any} */ entry) => ({ x: Math.round(entry.rect.x + entry.rect.w / 2), y: Math.round(entry.rect.y + entry.rect.h / 2) });
  const pointOf = async (/** @type {any} */ entry, /** @type {any} */ args) => {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    const size = await screenSize();
    return { x: Math.round(size.w / 2), y: Math.round(size.h / 2) };
  };

  /** A finger movement across the container (or the screen): `finger` is where the finger goes, `amount` the share of the length. */
  async function glide(/** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger, /** @type {string} */ action) {
    const size = entry ? { w: entry.rect.w, h: entry.rect.h } : await screenSize();
    const points = glidePoints({ size, middle: await pointOf(entry, args), finger, amount: args.amount });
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

  const wantsPart = (/** @type {any} */ options, /** @type {string} */ part) => !options.source || options.source.includes(part);

  return {
    observesWeb: Boolean(web),
    unsupported: { navigate: 'Abrir um endereço só funciona dentro de uma WebView que o Runner consegue ler; no resto do aparelho, toque nos elementos.' },
    degraded: { observe: 'A árvore nativa vem do uiautomator do Android, que interrompe testes de instrumentação rodando no mesmo aparelho.' },
    state: () => 'ready',
    ...(touch ? { touch, liveTouch } : {}),

    async observe(/** @type {any} */ options = {}) {
      const missing = /** @type {{ part: string, reason: string }[]} */ ([]);
      const reasonOf = (/** @type {any} */ error) => error?.details?.reason ?? error?.code ?? 'falhou';
      let webMiss;
      const [nativeSeen, webSeen] = await Promise.all([
        wantsPart(options, 'native') || !web ? dump().catch(error => { missing.push({ part: 'native.tree', reason: reasonOf(error) }); return undefined; }) : undefined,
        web && wantsPart(options, 'web') ? web.observe(options).catch((/** @type {any} */ error) => { webMiss = { part: 'web.tree', reason: reasonOf(error) }; return undefined; }) : undefined,
      ]);
      if (!nativeSeen && !webSeen) throw new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason: [...missing, ...(webMiss ? [webMiss] : [])].map(item => item.reason).join('; ') });
      const seen = composeObservation({ nativeSeen, webSeen, webMiss, missing });
      // The keyboard is its own window that the tree does not list: it joins the observation so that a touch under it is known before it is made.
      const keyboard = nativeSeen ? await keyboardOnScreen() : undefined;
      return keyboard ? { ...seen, nodes: [...seen.nodes, keyboard] } : seen;
    },
    /** Closes the keyboard (Back only closes it when it is up, and it is, or this is not asked). */
    async dismissKeyboard() { await input({ action: 'key', key: 'back' }); },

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
