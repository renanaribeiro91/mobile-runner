// @ts-check
import { askJavas, chooseJava } from '../../java/java-runtime.mjs';
import { probeXcode } from '../../apple/xcode.mjs';
import { FOUND_TTL_MS, SLOW_TTL_MS } from './tool-probes.constants.mjs';

/** @type {Map<string, { asked: Promise<any>, expires: number }>} */
const remembered = new Map();

/**
 * Asks once and keeps the answer for the time `ttl` gives it (0 = not kept): planning asks for Java and Xcode on every plan, and each answer starts programs.
 * A miss, a slow answer or a Java below what Android needs is kept for a minute only, and every answer is dropped when the person asks to check again or the Runner installs the tool. @template T @param {string} key @param {() => Promise<T>} run @param {(value: T) => number} ttl
 */
export function remember(key, run, ttl, now = Date.now) {
  const kept = remembered.get(key);
  if (kept && kept.expires > now()) return /** @type {Promise<T>} */ (kept.asked);
  const asked = run();
  const entry = { asked, expires: Number.POSITIVE_INFINITY };
  remembered.set(key, entry);
  asked.then(value => { const keep = ttl(value); if (keep > 0) entry.expires = now() + keep; else if (remembered.get(key) === entry) remembered.delete(key); }, () => { if (remembered.get(key) === entry) remembered.delete(key); });
  return asked;
}

/** Forgets what was learned: when the Runner installs a JDK, when the doctor checks again and when a plan asks for fresh answers. */
export const forgetToolProbes = () => remembered.clear();

/** Java that runs: one of 17 or newer if there is one (what Android needs), else whatever version runs, so the doctor can say which, from the same answers (nothing is run twice). */
async function androidJava(ask = askJavas) {
  const { answers, picked } = await ask({ minMajor: 17 });
  return picked ?? chooseJava(answers, { minMajor: 0 });
}
// Briefly kept too: a Java that is slow, below what Android needs or missing is asked again soon, and at once when the person asks to check again.
const javaTtl = (/** @type {any} */ found) => found && 'major' in found && found.major >= 17 ? FOUND_TTL_MS : SLOW_TTL_MS;

export const javaProbe = (ask = askJavas, now = Date.now) => remember('java', () => androidJava(ask), javaTtl, now);
export const xcodeProbe = (probe = probeXcode, now = Date.now) => remember('xcode', () => probe(), result => result.ok ? FOUND_TTL_MS : 0, now);

/** Reads `xcrun simctl list runtimes`: an iOS runtime counts only when it is available on this Mac. */
export const hasIosRuntime = (/** @type {string} */ text) => text.split(/\r?\n/).some(line => /iOS\s+[\d.]+.*\(/i.test(line) && !/unavailable/i.test(line));
