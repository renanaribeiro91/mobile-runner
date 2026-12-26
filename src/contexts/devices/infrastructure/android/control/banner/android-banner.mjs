// @ts-check
import { bannerArea } from '../../../../domain/screen/tree/sources/ui-dump.mjs';
import { waitBannerOut } from '../../../control/banner-guard.mjs';
import { BANNER_SHARE } from '../native/android-native.constants.mjs';

/**
 * Keeps the agent's touch off a notification banner. Android says the exact area the banner takes from the app, so a touch beside or below it goes on at once.
 * @param {{ adb: (args: string[], timeoutMs?: number) => Promise<string>, input: (action: any) => Promise<void>, sleep: (ms: number) => Promise<void> }} deps
 */
export function createBannerGuard({ adb, input, sleep }) {
  return {
    async clear(/** @type {{ x: number, y: number }} */ { x, y }, /** @type {{ w: number, h: number }} */ screen) {
      if (y >= screen.h * BANNER_SHARE) return;
      /** @type {ReturnType<typeof bannerArea>} */
      let area;
      await waitBannerOut({ sleep,
        async covered() {
          area = bannerArea(await adb(['shell', "dumpsys input | grep -E \"NotificationShade'.*touchableRegion\""], 5000).catch(() => ''), screen);
          return Boolean(area && x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h);
        },
        async dismiss() {
          if (!area) return;
          const middle = Math.round(area.x + area.w / 2);
          await input({ action: 'swipe', x: middle, y: Math.round(area.y + area.h * 0.7), x2: middle, y2: 0, durationMs: 150 });
        } });
    },
  };
}
