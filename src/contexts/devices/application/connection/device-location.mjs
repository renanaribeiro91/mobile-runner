// @ts-check
const NOT_REPORTED = 'O aparelho não informa a posição atual.';
const NONE_YET = 'O aparelho ainda não tem uma posição conhecida.';

/** The last position Android knows, from `dumpsys location`: the first `Location[provider lat,lon …]` it prints. @param {string} text @returns {{ latitude: number, longitude: number } | null} */
export function lastKnownAndroid(text) {
  const found = /Location\[\w+ (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(text);
  if (!found) return null;
  const latitude = Number(found[1]), longitude = Number(found[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

/**
 * Where the device is now, only when the platform can say: Android's last known position, the browser's geolocation (emulated or real). A Simulator and an iPhone
 * do not report it, and no value is made up.
 * @param {{ platform?: string, adb?: (args: string[]) => Promise<string>, evaluate?: (expression: string) => Promise<any> }} input
 * @returns {Promise<{ latitude: number, longitude: number } | { reason: string }>}
 */
export async function currentLocation({ platform, adb, evaluate }) {
  try {
    if (platform === 'android' && adb) return lastKnownAndroid(await adb(['shell', 'dumpsys', 'location'])) ?? { reason: NONE_YET };
    if (platform === 'web' && evaluate) {
      const { result } = await evaluate('new Promise(resolve => { if (!navigator.geolocation) return resolve(null); navigator.geolocation.getCurrentPosition(found => resolve({ latitude: found.coords.latitude, longitude: found.coords.longitude }), () => resolve(null), { timeout: 3000, maximumAge: 600000 }); })');
      const value = result?.value;
      return value && Number.isFinite(value.latitude) && Number.isFinite(value.longitude) ? { latitude: value.latitude, longitude: value.longitude } : { reason: NONE_YET };
    }
  } catch { return { reason: NONE_YET }; }
  return { reason: NOT_REPORTED };
}
