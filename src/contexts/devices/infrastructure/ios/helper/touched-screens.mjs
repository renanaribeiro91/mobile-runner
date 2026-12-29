// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { TRIES } from './touched-screens.constants.mjs';

/** @typedef {{ size?: { width: number, height: number }, touches: boolean, off: boolean, write: (text: string) => void }} Shown */

/**
 * The screens a program of this computer shows, and the finger on them: a Simulator and a real iPhone alike. One that cannot be shown this way (`shows` false) is seen and touched another way.
 * `open` starts the program: what it says goes to `onSaid`, `look` when there is a picture but no touch and `off` when the device is not there now, which says nothing about whether it can be shown.
 * @param {{ open: (id: string, how: { emit: (frame: any) => void, onSaid: (said: string) => void }) => { stop: () => void, write: (text: string) => void } }} deps
 */
export function createTouchedScreens({ open }) {
  /** @type {Map<string, Shown>} */
  const screens = new Map();
  /** @type {Map<string, number>} */
  const failures = new Map();
  const canTouch = (/** @type {string} */ id) => { const shown = screens.get(id); return Boolean(shown?.size && shown.touches); };

  return {
    shows: (/** @type {string} */ id) => (failures.get(id) ?? 0) < TRIES,
    /** Forgets that it could not be shown. @param {string} id */
    again: id => void failures.delete(id),
    /** @param {string} id @param {(frame: any) => void} emit */
    show(id, emit) {
      /** @type {Shown} */
      const shown = { touches: true, off: false, write: text => screen.write(text) };
      const close = () => { if (screens.get(id) === shown) screens.delete(id); };
      const screen = open(id, {
        onSaid: said => { if (/^look$/m.test(said)) shown.touches = false; if (/^off$/m.test(said)) shown.off = true; },
        emit(frame) {
          if (frame.kind === 'meta') { shown.size = { width: frame.width, height: frame.height }; failures.delete(id); }
          if (frame.kind === 'end') { close(); if (!shown.size && !shown.off) failures.set(id, (failures.get(id) ?? 0) + 1); }
          emit(frame);
        },
      });
      screens.set(id, shown);
      return { stop() { close(); screen.stop(); } };
    },
    canTouch,
    /** One event of the finger, in pixels of the picture shown. @param {string} id @param {'down' | 'move' | 'up' | 'cancel'} phase @param {number} x @param {number} y */
    async touch(id, phase, x, y) {
      const shown = screens.get(id);
      if (!shown?.size || !shown.touches) throw new RunnerError('OPERATION_UNSUPPORTED');
      shown.write(`${phase === 'cancel' ? 'up' : phase} ${x / shown.size.width} ${y / shown.size.height}\n`);
    },
  };
}
