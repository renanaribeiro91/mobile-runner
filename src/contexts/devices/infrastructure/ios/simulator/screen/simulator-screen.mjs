// @ts-check
import { RunnerError } from '../../../../../../shared/domain/errors/errors.mjs';
import { startHelperScreen } from '../../helper/helper-picture.mjs';
import { ensureHelper } from '../../mirroring/mirroring-helper.mjs';
import { SIMULATOR_SOURCE } from './simulator-helper.mjs';
import { FIRST_MS, FRAMES_PER_SECOND, SILENT_MS, TRIES } from './simulator-screen.constants.mjs';

/** Compiled once per version; asking ahead leaves nothing to wait for when the Simulator is shown. */
const simulatorHelper = () => ensureHelper({ source: SIMULATOR_SOURCE });

/**
 * The Simulators shown straight from this computer, and the finger on them. A Simulator that cannot be shown this way (`shows` false) is shown and touched by its control.
 * @param {{ helper?: () => Promise<string>, start?: any }} [deps]
 */
export function createSimulatorScreens({ helper = simulatorHelper, start } = {}) {
  /** @type {Map<string, { size?: { width: number, height: number }, touches: boolean, write: (text: string) => void }>} */
  const open = new Map();
  /** @type {Map<string, number>} */
  const failures = new Map();
  const canTouch = (/** @type {string} */ udid) => { const shown = open.get(udid); return Boolean(shown?.size && shown.touches); };

  return {
    warm: () => void helper().catch(() => {}),
    shows: (/** @type {string} */ udid) => (failures.get(udid) ?? 0) < TRIES,
    /** @param {string} udid @param {(frame: any) => void} emit */
    show(udid, emit) {
      /** @type {{ size?: { width: number, height: number }, touches: boolean, off: boolean, write: (text: string) => void }} */
      const shown = { touches: true, off: false, write: text => screen.write(text) };
      const close = () => { if (open.get(udid) === shown) open.delete(udid); };
      const screen = startHelperScreen({ helper, args: [udid, String(FRAMES_PER_SECOND)], causeOf: () => 'DEVICE_UNREACHABLE', silentMs: SILENT_MS, firstMs: FIRST_MS, start,
        onSaid: said => { if (said.includes('look')) shown.touches = false; if (said.includes('off')) shown.off = true; },
        emit(frame) {
          if (frame.kind === 'meta') { shown.size = { width: frame.width, height: frame.height }; failures.delete(udid); }
          if (frame.kind === 'end') {
            close();
            // One that is off, or starting again, says nothing about whether it can be shown.
            if (!shown.size && !shown.off) failures.set(udid, (failures.get(udid) ?? 0) + 1);
          }
          emit(frame);
        } });
      open.set(udid, shown);
      return { stop() { close(); screen.stop(); } };
    },
    canTouch,
    /** One event of the finger, in pixels of the picture shown. @param {string} udid @param {'down' | 'move' | 'up' | 'cancel'} phase @param {number} x @param {number} y */
    async touch(udid, phase, x, y) {
      const shown = open.get(udid);
      if (!shown?.size || !shown.touches) throw new RunnerError('OPERATION_UNSUPPORTED');
      shown.write(`${phase === 'cancel' ? 'up' : phase} ${x / shown.size.width} ${y / shown.size.height}\n`);
    },
  };
}
