// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { PAGE_HAND } from './page-hand-script.mjs';
import { KEY_OPS, NO_FIELD, NO_KEY, NO_TARGET, STEP_MS, SWIPE_STEPS } from './page-hand.constants.mjs';

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ width: number, height: number }} Size */

/**
 * What the person does on the picture of an iPhone or Simulator, played by the app's own page over `command`: nothing is opened on the device and nothing has to get ready.
 * Points are pixels of the picture, whose size `sizeOf` tells. What is not the app's page (an alert of the system, another app) is out of its reach.
 * @param {{ command: (method: string, params: object) => Promise<any>, sizeOf: () => Size | undefined, sleep?: (ms: number) => Promise<void> }} deps
 */
export function createPageHand({ command, sizeOf, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  const evaluate = async (/** @type {string} */ expression) => (await command('Runtime.evaluate', { expression, returnByValue: true }))?.result?.value;
  /** The page keeps its hand until it is reloaded: only then it is sent again. @param {object} what */
  async function play(what) {
    const asked = `__runnerHand(${JSON.stringify(what)})`;
    const answer = await evaluate(`window.__runnerHand ? ${asked} : 'install'`);
    return answer === 'install' ? evaluate(`window.__runnerHand = ${PAGE_HAND}, ${asked}`) : answer;
  }
  async function touch(/** @type {'down' | 'move' | 'up' | 'cancel'} */ phase, /** @type {number} */ x, /** @type {number} */ y) {
    const size = sizeOf();
    if (!size) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_TARGET });
    const answer = await play({ op: phase, x: x / size.width, y: y / size.height, ratio: size.height / size.width });
    if (phase === 'down' && !answer?.ok) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_TARGET });
  }
  async function type(/** @type {{ op: string, text?: string }} */ what) {
    if ((await play(what))?.missing) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_FIELD });
  }
  /** The whole path at once, in the time the person took. @param {(Point & { t: number })[]} path */
  async function drag(path) {
    const [first, ...rest] = path;
    await touch('down', first.x, first.y);
    let at = first.t;
    for (const point of rest) { if (point.t > at) await sleep(point.t - at); at = point.t; await touch('move', point.x, point.y); }
    const last = path[path.length - 1];
    await touch('up', last.x, last.y);
  }

  return {
    touch,
    /** One whole action, as the window sends it. @param {string} action @param {any} args */
    async act(action, args) {
      if (action === 'tap') { await touch('down', args.at.x, args.at.y); await touch('up', args.at.x, args.at.y); return { ok: true }; }
      if (action === 'swipe' && args.at && args.to) {
        const path = args.path?.length > 1 ? args.path : Array.from({ length: SWIPE_STEPS + 1 }, (_, step) => ({ x: args.at.x + (args.to.x - args.at.x) * step / SWIPE_STEPS, y: args.at.y + (args.to.y - args.at.y) * step / SWIPE_STEPS, t: step * STEP_MS }));
        await drag(path); return { ok: true };
      }
      if (action === 'type') { await type({ op: 'text', text: String(args.text) }); return { ok: true }; }
      const op = action === 'press' ? KEY_OPS[/** @type {keyof typeof KEY_OPS} */ (args.key)] : undefined;
      if (!op) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: NO_KEY });
      await type({ op });
      return { ok: true };
    },
  };
}
