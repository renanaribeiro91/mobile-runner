// @ts-check
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { glidePoints } from '../../domain/device-tree.mjs';
import { createFusedObserver } from '../fused-observation.mjs';
import { keyboardNode, parseUiDump } from '../../domain/ui-dump.mjs';
import { createBannerGuard } from './android-banner.mjs';

const DUMP_TIMEOUT_MS = 20000;
const DUMP_TARGETS = ['/dev/tty', '/dev/stdout'];
const RETRY_AFTER_IDLE_MS = 5000;
const KEYBOARD_MS = 400;
const FACTS_MS = 300;
const REASONS = {
  IDLE: 'a tela nunca fica parada (animação ou vídeo) e o Android não entrega a árvore assim',
  NO_ROOT: 'o Android não entregou a árvore agora (tela em transição)',
  EMPTY: 'o aparelho devolveu uma resposta vazia no lugar da árvore',
  UNREACHABLE: 'o aparelho não respondeu ao pedido da árvore',
};
/** A failed reading is worth waking the screen only when the device did not answer or answered nothing. */
const WAKES = new Set([REASONS.UNREACHABLE, REASONS.EMPTY]);
const SYSTEM_DIALOG = /mCurrentFocus=Window\{\S+ \S+ (?:android|com\.(?:google\.)?android\.(?:permissioncontroller|packageinstaller|systemui)|com\.google\.android\.gms)\//;
const FINGER = { down: 'up', up: 'down', left: 'right', right: 'left' };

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
  /** @type {{ w: number, h: number } | undefined} */
  let lastScreen;
  let blockedUntil = 0;
  let blockedBy = '';
  /** @type {{ at: number, text: Promise<string> } | undefined} */
  let facts;
  const input = (/** @type {any} */ action) => { facts = undefined; return sendInput(action); };
  /** The keyboard window and the window in focus come from one adb call, shared by the readings made within a moment (a gesture ends the sharing). */
  const windowFacts = () => {
    if (!facts || now() - facts.at > FACTS_MS) facts = { at: now(), text: adb(['shell', "dumpsys window | grep -E 'type=ime|mCurrentFocus'"], 5000) };
    return facts.text;
  };

  /** A screen that is off is woken; one still behind a lock the person must open is reported. Whether anything changed says if the failed reading is worth repeating. */
  async function wake() {
    const power = await adb(['shell', 'dumpsys', 'power']).catch(() => '');
    const asleep = /mWakefulness=(Asleep|Dozing)/.test(power);
    if (asleep) await adb(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']).catch(() => {});
    const covered = async () => /\b(?:mShowingLockscreen|mDreamingLockscreen|isKeyguardShowing|isStatusBarKeyguard)=true\b/.test(await adb(['shell', 'dumpsys', 'window']).catch(() => ''));
    if (!await covered()) return asleep;
    await adb(['shell', 'wm', 'dismiss-keyguard']).catch(() => {});
    if (await covered()) { note?.('O aparelho está bloqueado: desbloqueie para o agente continuar', 'warn'); throw new RunnerError('DEVICE_LOCKED'); }
    note?.('Desbloqueou o aparelho');
    return true;
  }

  async function dump() {
    try { return await read(); }
    catch (error) {
      if (!WAKES.has(error?.details?.reason) || !await wake()) throw error;
      return read();
    }
  }

  async function read() {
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
    try { return keyboardNode(await windowFacts()); } catch { return undefined; }
  }

  /** Whether a system dialog (permissions, installer, system UI, "app not responding") has the focus: the app's cached screen is not what is in front. */
  async function systemDialogInFront() {
    return SYSTEM_DIALOG.test(await windowFacts());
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
  const observeFused = createFusedObserver({ readNative: dump, web, extra: keyboardOnScreen, covered: systemDialogInFront, unavailable: reason => new RunnerError('NATIVE_TREE_UNAVAILABLE', { reason }) });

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
