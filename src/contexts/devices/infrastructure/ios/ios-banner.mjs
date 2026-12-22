// @ts-check
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { BANNER_LEAVES, BANNER_LOOK_MS, BANNER_LOOKS, BANNER_SHARE } from './ios-native.constants.mjs';

/**
 * Keeps the agent's touch off a notification banner over the app under test (`appId`): the touch would open the notification instead.
 * `placeOf` gives where the touch goes and `screenOf` the screen, both in points.
 * @param {{ appId?: string, placeOf: (client: any, entry: any, args: any) => Promise<{ x: number, y: number }>, screenOf: (client: any) => Promise<{ w: number, h: number }>, sleep: (ms: number) => Promise<void> }} deps
 */
export function createBannerGuard({ appId, placeOf, screenOf, sleep }) {
  const inFront = async (/** @type {any} */ client) => (await client.activeApp().catch(() => ({ bundleId: '' }))).bundleId === appId;
  const covered = async (/** @type {any} */ client) => await client.appOnTop().catch(() => appId) !== appId && await inFront(client);

  return {
    /** Waits for the banner to leave; one that stays is swiped up, which closes it without opening it. */
    async clear(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args) {
      const { w, h } = await screenOf(client);
      if ((await placeOf(client, entry, args)).y >= h * BANNER_SHARE) return;
      for (let look = 0; look < BANNER_LOOKS; look++) {
        if (!await covered(client)) return;
        if (look === BANNER_LEAVES) await client.gesture([{ x: w / 2, y: w * BANNER_SHARE, t: 0 }, { x: w / 2, y: 0, t: 150 }]);
        await sleep(BANNER_LOOK_MS);
      }
      throw new RunnerError('NOTIFICATION_OVER_APP');
    },
  };
}
