// @ts-check
import { waitBannerOut } from '../../../control/banner-guard.mjs';
import { BANNER_ARRIVING_MS, BANNER_SHARE } from '../native/ios-native.constants.mjs';

/**
 * Keeps the agent's touch off a notification banner over the app under test (`appId`): the touch would open the notification instead.
 * `placeOf` gives where the touch goes and `screenOf` the screen, both in points.
 * @param {{ appId?: string, placeOf: (client: any, entry: any, args: any) => Promise<{ x: number, y: number }>, screenOf: (client: any) => Promise<{ w: number, h: number }>, sleep: (ms: number) => Promise<void> }} deps
 */
export function createBannerGuard({ appId, placeOf, screenOf, sleep }) {
  const inFront = async (/** @type {any} */ client) => (await client.activeApp().catch(() => ({ bundleId: '' }))).bundleId === appId;
  const bannerOnTop = async (/** @type {any} */ client) => await client.appOnTop().catch(() => appId) !== appId && await inFront(client);
  const covered = async (/** @type {any} */ client) => {
    if (await bannerOnTop(client)) return true;
    await sleep(BANNER_ARRIVING_MS);
    return bannerOnTop(client);
  };

  return {
    async clear(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args) {
      const { w, h } = await screenOf(client);
      if ((await placeOf(client, entry, args)).y >= h * BANNER_SHARE) return;
      await waitBannerOut({ covered: () => covered(client), sleep,
        dismiss: () => client.gesture([{ x: w / 2, y: w * BANNER_SHARE, t: 0 }, { x: w / 2, y: 0, t: 150 }]) });
    },
  };
}
