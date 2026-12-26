import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { onDevice } from './adb-address.mjs';
import { CLEAR_MARGIN, CLEAR_BATCH, DRAG_HOLD_MS, DRAG_STEPS, printable } from './adb-input.constants.mjs';

const androidKeys = { back: 'KEYCODE_BACK', home: 'KEYCODE_HOME', apps: 'KEYCODE_APP_SWITCH', enter: 'KEYCODE_ENTER', delete: 'KEYCODE_DEL', tab: 'KEYCODE_TAB', escape: 'KEYCODE_ESCAPE' };
const inputFailed = output => /(^|\n)\s*(Error|Usage:|Unknown command)/i.test(output);

/** adb `input text` treats spaces and shell metacharacters specially; escape them for the device shell. */
export function androidInputText(text) {
  return text.replace(/[\\'"`$&|;<>(){}*?!#~^[\]]/g, '\\$&').replace(/ /g, '%s');
}

/**
 * The `adb shell input` calls one gesture takes, as argument lists (pixels of the captured frame), each with the pause that follows it.
 * `clear` moves to the end and deletes `length` characters plus a small margin (one `keyevent` takes several key codes: AOSP `InputShellCommand`).
 * `drag` presses, moves in steps, waits and lifts (no fling: a list stops where it was dragged); the `swipe` it falls back to
 * on systems without `input motionevent` (API 30 and later) lets go while moving.
 */
export function androidInputPlan(input) {
  const step = (args, pauseMs = 0) => ({ args, pauseMs });
  switch (input.action) {
    case 'tap': return { steps: [step(['tap', String(input.x), String(input.y)])] };
    case 'long_press': return { steps: [step(['swipe', String(input.x), String(input.y), String(input.x), String(input.y), String(input.durationMs ?? 800)])] };
    case 'swipe': return { steps: [step(['swipe', String(input.x), String(input.y), String(input.x2), String(input.y2), String(input.durationMs ?? 250)])] };
    case 'drag': {
      const duration = input.durationMs ?? 400;
      const at = fraction => [String(Math.round(input.x + (input.x2 - input.x) * fraction)), String(Math.round(input.y + (input.y2 - input.y) * fraction))];
      const moves = Array.from({ length: DRAG_STEPS }, (_, index) => step(['motionevent', 'MOVE', ...at((index + 1) / DRAG_STEPS)], Math.round(duration / DRAG_STEPS)));
      return { steps: [step(['motionevent', 'DOWN', ...at(0)], DRAG_HOLD_MS), ...moves, step(['motionevent', 'UP', ...at(1)])],
        fallback: [step(['swipe', String(input.x), String(input.y), String(input.x2), String(input.y2), String(duration)])] };
    }
    case 'text':
      if (typeof input.text !== 'string' || !printable.test(input.text)) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'O Android só recebe letras sem acento, números e símbolos comuns por aqui. Para acentos, escreva em um campo da página (WebView) pelo elemento dela.' });
      return { steps: [step(['text', androidInputText(input.text)])] };
    case 'key':
      if (!androidKeys[input.key]) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'Avançar e recarregar não existem fora de uma página; use voltar, início, apps recentes, enter, apagar, tab ou esc.' });
      return { steps: [step(['keyevent', androidKeys[input.key]])] };
    case 'clear': {
      if (!Number.isInteger(input.length) || input.length < 0) throw new RunnerError('ARGUMENT_INVALID');
      const batches = [];
      for (let left = input.length + CLEAR_MARGIN; left > 0; left -= CLEAR_BATCH) batches.push(step(['keyevent', ...Array(Math.min(left, CLEAR_BATCH)).fill('KEYCODE_DEL')]));
      return { steps: [step(['keyevent', 'KEYCODE_MOVE_END']), ...batches] };
    }
    default: throw new RunnerError('DEVICE_ACTION_UNAVAILABLE');
  }
}

/**
 * Forwards one gesture to an Android device: pixel coordinates of the captured frame.
 * iPhone and Simulator take their gestures through WebDriverAgent, not here.
 */
export async function sendInput(platform, device, input, { adb, exec = run, sleep = delay } = {}) {
  requireCondition(platform === 'android' && deviceId.test(device), 'DEVICE_ACTION_UNAVAILABLE');
  const { steps, fallback } = androidInputPlan(input);
  const tool = adb ?? await androidTool('adb');
  const perform = async list => {
    for (const { args, pauseMs } of list) {
      const output = await exec(tool, [...onDevice(device), 'shell', 'input', ...args], 10000);
      if (inputFailed(String(output ?? ''))) throw new RunnerError('INPUT_UNSUPPORTED');
      if (pauseMs) await sleep(pauseMs);
    }
  };
  if (!fallback) return perform(steps);
  try { await perform(steps); } catch { await perform(fallback); }
}
