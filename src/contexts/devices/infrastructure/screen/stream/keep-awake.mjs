// @ts-check
import { AWAKE_MS } from './keep-awake.constants.mjs';

/**
 * Keeps the Wi-Fi of a phone awake while its screen is shown, so the picture and the touch do not wait for it: one byte at a time through adb, thrown away on the phone. No setting of the phone changes.
 * @param {string} adb @param {string[]} way the arguments that point adb at the phone @param {typeof import('../../../../../shared/process/execution/child/child.mjs').spawn} start @returns {() => void}
 */
export function keepAwake(adb, way, start) {
  const child = start(adb, [...way, 'shell', 'cat >/dev/null'], { shell: false, stdio: ['pipe', 'ignore', 'ignore'] });
  const { stdin } = child;
  // A connection that stopped takes nothing more: what waits here would only come late.
  const timer = setInterval(() => { if (stdin?.writable && !stdin.writableNeedDrain) stdin.write('.'); }, AWAKE_MS);
  timer.unref();
  const stop = () => clearInterval(timer);
  stdin?.on('error', stop);
  child.once('error', stop); child.once('exit', stop);
  return () => { stop(); child.kill(); };
}
