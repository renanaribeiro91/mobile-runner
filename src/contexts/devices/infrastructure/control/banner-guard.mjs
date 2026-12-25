// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { BANNER_LOOK_MS, BANNER_LOOKS, BANNER_SWIPE_EVERY } from './banner-guard.constants.mjs';

/**
 * Keeps the agent's touch off a notification banner, which the touch would open: swipes it up, which only sends it to the notification drawer, and gives up when it does not leave.
 * Each platform says how it knows the place of the touch is `covered` and how a banner is swiped up.
 * @param {{ covered: () => Promise<boolean>, dismiss: () => Promise<void>, sleep: (ms: number) => Promise<void> }} deps
 */
export async function waitBannerOut({ covered, dismiss, sleep }) {
  for (let look = 0; look < BANNER_LOOKS; look++) {
    if (!await covered()) return;
    if (look % BANNER_SWIPE_EVERY === 1) await dismiss();
    await sleep(BANNER_LOOK_MS);
  }
  throw new RunnerError('NOTIFICATION_OVER_APP');
}
