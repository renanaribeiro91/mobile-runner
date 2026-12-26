import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { createIdleDeadline } from '../../../../../shared/process/execution/idle/idle-deadline.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../../../shared/process/execution/idle/idle-deadline.constants.mjs';
import { run } from '../../connection/command/device-command.mjs';

/** Two starts of the same virtual device boot it once: the second finds it running. */
const emulatorBoots = new Map();

export async function oneBootPerAvd(name, boot) {
  const previous = emulatorBoots.get(name) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(boot);
  const settled = current.catch(() => {});
  emulatorBoots.set(name, settled);
  try { return await current; } finally { if (emulatorBoots.get(name) === settled) emulatorBoots.delete(name); }
}

/**
 * The patience of a boot: no total limit, because each step it reaches (emulator started, listed by adb, boot completed, animation over) renews the wait.
 * Only `idleMs` stuck on one step ends it (or the generous total ceiling), and the error says which step.
 */
export function bootPatience(idleMs, ceilingMs = LONG_OPERATION_CEILING_MS) {
  let stage = 'start', expired = false;
  const idle = createIdleDeadline(idleMs, () => { expired = true; }, { ceilingMs, onCeiling: () => { expired = true; } });
  return { progress(next) { if (next !== stage) { stage = next; idle.touch(); } }, expired: () => expired, stage: () => stage, clear: () => idle.clear(), timeout: () => new RunnerError('DEVICE_BOOT_TIMEOUT', { stage }) };
}

export async function waitAndroidBoot(adb, serial, signal, patience) {
  patience.progress('boot');
  while (!patience.expired()) {
    signal?.throwIfAborted();
    const booted = await run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], 5000).catch(() => '');
    if (booted.trim() === '1') {
      // The boot animation is the last step; a device that does not report it is done.
      const animation = await run(adb, ['-s', serial, 'shell', 'getprop', 'init.svc.bootanim'], 5000).catch(() => '');
      if (animation.trim() !== 'running') return;
      patience.progress('animation');
    }
    await delay(2000);
  }
  throw patience.timeout();
}
