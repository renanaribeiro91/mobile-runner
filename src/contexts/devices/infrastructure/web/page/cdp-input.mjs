// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { GESTURE_STEPS, GESTURE_PAUSE_MS } from './cdp-page.constants.mjs';

/** The mouse, keys and finger of a page, over its DevTools `command`. `onScale` hears the pixel ratio a live finger found. @param {{ command: (method: string, params?: object) => Promise<any>, sleep: (ms: number) => Promise<void>, onScale: (scale: number) => void }} deps */
export function createCdpInput({ command, sleep, onScale }) {
  const mouse = (/** @type {string} */ type, /** @type {number} */ x, /** @type {number} */ y, /** @type {object} */ extra = {}) =>
    command('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' || type === 'mouseWheel' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' || type === 'mouseWheel' ? 0 : 1, ...extra });

  /** @type {{ touch: boolean, scale: number } | null} */
  let held = null;
  const TOUCH_TYPES = { down: 'touchStart', move: 'touchMove', up: 'touchEnd', cancel: 'touchCancel' };
  async function follow(/** @type {'down' | 'move' | 'up' | 'cancel'} */ phase, /** @type {number} */ x, /** @type {number} */ y) {
    if (phase === 'down') {
      const { result } = await command('Runtime.evaluate', { expression: '({ dpr: devicePixelRatio, touch: matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0 })', returnByValue: true });
      held = { touch: result.value.touch, scale: result.value.dpr };
      onScale(held.scale);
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

  return { mouse, follow, press, gesture };
}
