// @ts-check
/** What each Capacitor major asks of the computer (its environment setup page); a newer one asks at least what the last known does. */
const NEEDS = [{ major: 8, java: 21, xcode: 26 }, { major: 7, java: 21, xcode: 16 }, { major: 6, java: 17, xcode: 15 }, { major: 5, java: 17, xcode: 14 }, { major: 0, java: 11, xcode: 0 }];

/** @param {string | null | undefined} packageText package.json of the app @returns {{ java: number, xcode: number } | null} null when the app does not use Capacitor */
export function capacitorNeeds(packageText) {
  let pkg = null;
  try { pkg = JSON.parse(packageText ?? 'null'); } catch { return null; }
  const declared = pkg?.dependencies?.['@capacitor/core'] ?? pkg?.devDependencies?.['@capacitor/core'];
  const major = Number(/\d+/.exec(typeof declared === 'string' ? declared : '')?.[0] ?? NaN);
  return NEEDS.find(item => major >= item.major) ?? null;
}

/** @param {string} version of the Mac's Xcode @param {{ xcode: number } | null} needs */
export const xcodeServes = (version, needs) => !needs || Number.parseInt(version, 10) >= needs.xcode;
