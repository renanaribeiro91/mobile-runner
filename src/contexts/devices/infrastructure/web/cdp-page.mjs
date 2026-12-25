// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { safeUrl } from '../../domain/screen/device-tree.mjs';
import { walkerSource } from './page-walker.mjs';

const KEYS = {
  enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  delete: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
  tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
  escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
};
const NOT_IN_A_BROWSER = 'Início e apps recentes não existem no navegador; use voltar, avançar, recarregar, enter, apagar, tab ou esc.';
const NOT_ACTIONABLE = { HIDDEN: 'o elemento está escondido', COVERED: 'outro elemento está por cima dele', DISABLED: 'o elemento está desativado' };
const LONG_PRESS_MS = 600;
const GESTURE_STEPS = 8;
const GESTURE_PAUSE_MS = 16;
const SETTLE_MS = 150;

/**
 * Controls one page over a DevTools-protocol `command(method, params)`. Chromium and WebKit pages take the same walker;
 * what differs is only which methods the connection allows (WebKit has no `Input` domain: its adapter will implement gestures natively).
 * Rects leave in capture pixels (CSS pixels times the device pixel ratio); `at` arrives in them.
 * With `live` the page also takes a finger that follows the person's (`touch(phase, x, y)`, capture pixels): touch events on a touch page, mouse events on a desktop one.
 * @param {{ command: (method: string, params?: object) => Promise<any>, sleep?: (ms: number) => Promise<void>, live?: boolean }} deps
 */
export function createCdpPage({ command, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), live = false }) {
  /** @type {string | undefined} */
  let windowId;
  let scale = 1;

  async function callPage(/** @type {object} */ request) {
    for (let attempt = 0; ; attempt++) {
      try {
        windowId ??= (await command('Runtime.evaluate', { expression: 'globalThis', objectGroup: 'mr-control' })).result.objectId;
        let answer = await command('Runtime.callFunctionOn', { objectId: windowId, functionDeclaration: walkerSource, arguments: [{ value: request }], returnByValue: true, awaitPromise: true });
        // WebKit answers callFunctionOn with the promise and says `wasThrown` where Chromium says `exceptionDetails`.
        if (answer.result?.subtype === 'promise') answer = await command('Runtime.awaitPromise', { promiseObjectId: answer.result.objectId, returnByValue: true });
        if (answer.exceptionDetails || answer.wasThrown) throw new RunnerError('WEB_COMMAND_FAILED');
        return answer.result.value;
      } catch (error) {
        windowId = undefined;
        if (attempt || /** @type {any} */ (error)?.code === 'WEB_COMMAND_DENIED') throw error;
      }
    }
  }

  async function observe(/** @type {{ scope?: string }} */ { scope = 'viewport' } = {}) {
    const seen = await callPage({ op: 'observe', scope });
    scale = seen.screen.scale;
    return seen;
  }

  async function prepare(/** @type {any} */ entry) {
    const seen = await callPage({ op: 'prepare', key: entry.key });
    if (seen.error === 'STALE') throw new RunnerError('STALE_REF');
    if (seen.error) throw new RunnerError('ELEMENT_NOT_ACTIONABLE', { reason: seen.by ? `"${seen.by}" está por cima dele` : NOT_ACTIONABLE[seen.error] ?? 'não recebe a ação' });
    scale = seen.dpr;
    return seen;
  }

  async function viewport() {
    const { result } = await command('Runtime.evaluate', { expression: '({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio })', returnByValue: true });
    scale = result.value.dpr;
    return result.value;
  }

  /** Where an op happens, in CSS pixels: the element's centre, or `at` given in capture pixels. */
  async function pointOf(/** @type {any} */ entry, /** @type {any} */ args) {
    if (entry) { const seen = await prepare(entry); return { x: seen.x, y: seen.y, viewport: seen.viewport }; }
    const size = await viewport();
    const at = args.at ? { x: args.at.x / scale, y: args.at.y / scale } : { x: size.w / 2, y: size.h / 2 };
    return { ...at, viewport: size };
  }

  const mouse = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {object} */ extra = {}) =>
    command('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' || type === 'mouseWheel' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' || type === 'mouseWheel' ? 0 : 1, ...extra });

  /** @type {{ touch: boolean, scale: number } | null} */
  let held = null;
  const TOUCH_TYPES = { down: 'touchStart', move: 'touchMove', up: 'touchEnd', cancel: 'touchCancel' };
  async function follow(/** @type {'down' | 'move' | 'up' | 'cancel'} */ phase, /** @type {number} */ x, /** @type {number} */ y) {
    if (phase === 'down') {
      const { result } = await command('Runtime.evaluate', { expression: '({ dpr: devicePixelRatio, touch: matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0 })', returnByValue: true });
      held = { touch: result.value.touch, scale: result.value.dpr };
      scale = held.scale;
    }
    if (!held) throw new RunnerError('ARGUMENT_INVALID');
    const { touch, scale: pixelRatio } = held;
    const [left, top] = [x / pixelRatio, y / pixelRatio];
    const lifting = phase === 'up' || phase === 'cancel';
    if (lifting) held = null;
    if (touch) { await command('Input.dispatchTouchEvent', { type: TOUCH_TYPES[phase], touchPoints: lifting ? [] : [{ x: left, y: top, id: 1 }] }); return; }
    if (phase === 'down') { await mouse('mouseMoved', left, top); await mouse('mousePressed', left, top); return; }
    await mouse(lifting ? 'mouseReleased' : 'mouseMoved', left, top, lifting ? {} : { button: 'left', buttons: 1 });
  }

  async function press(/** @type {any} */ key) {
    await command('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await command('Input.dispatchKeyEvent', { type: 'keyUp', key: key.key, code: key.code, windowsVirtualKeyCode: key.windowsVirtualKeyCode });
  }

  async function gesture(/** @type {{ x: number, y: number }} */ from, /** @type {{ x: number, y: number }} */ to, /** @type {number} */ hold = 0) {
    await mouse('mouseMoved', from.x, from.y);
    await mouse('mousePressed', from.x, from.y);
    if (hold) await sleep(hold);
    for (let step = 1; step <= GESTURE_STEPS; step++) {
      await mouse('mouseMoved', from.x + (to.x - from.x) * step / GESTURE_STEPS, from.y + (to.y - from.y) * step / GESTURE_STEPS, { buttons: 1 });
      await sleep(GESTURE_PAUSE_MS);
    }
    await mouse('mouseReleased', to.x, to.y);
  }

  const toward = (/** @type {{ x: number, y: number }} */ from, /** @type {string} */ direction, /** @type {number} */ distance) =>
    ({ x: from.x + (direction === 'right' ? distance : direction === 'left' ? -distance : 0), y: from.y + (direction === 'down' ? distance : direction === 'up' ? -distance : 0) });

  return {
    observe,
    url: async () => (await command('Runtime.evaluate', { expression: 'location.href', returnByValue: true })).result.value,
    state: () => 'ready',
    /** Whether the focused element is a field that takes text, so typing with no element can go there. */
    editable: async () => (await callPage({ op: 'active' })).editable === true,
    degraded: { press: NOT_IN_A_BROWSER },
    ...(live ? { touch: follow } : {}),

    async tap(/** @type {any} */ entry, /** @type {any} */ args) {
      const { x, y } = await pointOf(entry, args);
      await mouse('mouseMoved', x, y);
      await mouse('mousePressed', x, y);
      await mouse('mouseReleased', x, y);
    },
    async long_press(/** @type {any} */ entry, /** @type {any} */ args) {
      const { x, y } = await pointOf(entry, args);
      await gesture({ x, y }, { x, y }, args.durationMs ?? LONG_PRESS_MS);
    },
    async type(/** @type {any} */ entry, /** @type {any} */ args) {
      if (typeof args.text !== 'string' || !args.text) throw new RunnerError('ARGUMENT_INVALID');
      if (entry) { await prepare(entry); await callPage({ op: 'focus', key: entry.key }); }
      await command('Input.insertText', { text: args.text });
    },
    async clear(/** @type {any} */ entry) {
      if (!entry) throw new RunnerError('ARGUMENT_INVALID');
      await prepare(entry);
      await callPage({ op: 'focus', key: entry.key, select: true });
      await press(KEYS.delete);
    },
    async scroll(/** @type {any} */ entry, /** @type {any} */ args) {
      const { x, y, viewport: size } = await pointOf(entry, args);
      const distance = (args.amount ?? 0.5) * (['left', 'right'].includes(args.direction) ? size.w : size.h);
      const sign = ['down', 'right'].includes(args.direction) ? 1 : -1;
      await mouse('mouseWheel', x, y, ['left', 'right'].includes(args.direction) ? { deltaX: sign * distance, deltaY: 0 } : { deltaX: 0, deltaY: sign * distance });
      await sleep(SETTLE_MS);
    },
    async swipe(/** @type {any} */ entry, /** @type {any} */ args) {
      const { x, y, viewport: size } = await pointOf(entry, args);
      const distance = (args.amount ?? 0.5) * (['left', 'right'].includes(args.direction) ? size.w : size.h);
      await gesture({ x, y }, toward({ x, y }, args.direction, distance));
      await sleep(SETTLE_MS);
    },
    async drag(/** @type {any} */ entry, /** @type {any} */ args) {
      const from = await pointOf(entry, args);
      const to = args.toEntry ? await prepare(args.toEntry) : args.to && typeof args.to === 'object' ? { x: args.to.x / scale, y: args.to.y / scale } : null;
      if (!to) throw new RunnerError('ARGUMENT_INVALID');
      await gesture(from, to);
    },
    async press(/** @type {any} */ _entry, /** @type {any} */ args) {
      if (KEYS[/** @type {keyof typeof KEYS} */ (args.key)]) return press(KEYS[/** @type {keyof typeof KEYS} */ (args.key)]);
      if (args.key === 'reload') { await command('Page.reload'); return; }
      if (args.key === 'back' || args.key === 'forward') {
        const { currentIndex, entries } = await command('Page.getNavigationHistory');
        const target = entries[currentIndex + (args.key === 'back' ? -1 : 1)];
        if (!target) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: args.key === 'back' ? 'Não há página anterior no histórico.' : 'Não há página seguinte no histórico.' });
        await command('Page.navigateToHistoryEntry', { entryId: target.id });
        return;
      }
      throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NOT_IN_A_BROWSER });
    },
    async navigate(/** @type {any} */ _entry, /** @type {any} */ args) {
      if (!safeUrl(String(args.url ?? ''))) throw new RunnerError('ARGUMENT_INVALID');
      const { errorText } = await command('Page.navigate', { url: args.url });
      if (errorText) throw new RunnerError('WEB_COMMAND_FAILED');
    },
    async screenshot() { return (await command('Page.captureScreenshot', { format: 'png' })).data; },
  };
}
