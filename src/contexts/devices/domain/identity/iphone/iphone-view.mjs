// @ts-check
import { DIRECT_FROM } from './iphone-view.constants.mjs';

/** @typedef {'direct' | 'cable' | 'wifi'} IphoneView */

/** Whether this iOS offers its own screen and touch to the computer. @param {{ ios?: number }} phone */
export const offersScreen = ({ ios = 0 }) => ios >= DIRECT_FROM;

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. The person never chooses nor turns anything on, and it never opens the automator:
 * the iPhone's own screen, touch included, over the cable or the Wi-Fi alike (`direct`); where it is not offered or did not open, the cable shows the phone, or its own Screen Mirroring over Wi-Fi.
 * @param {{ connection?: 'usb' | 'wifi', direct?: boolean }} phone @returns {IphoneView}
 */
export function iphoneView({ connection, direct }) {
  if (direct) return 'direct';
  return connection === 'usb' ? 'cable' : 'wifi';
}
