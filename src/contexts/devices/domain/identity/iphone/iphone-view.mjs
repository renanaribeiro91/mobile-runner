// @ts-check

/** @typedef {'cable' | 'wifi'} IphoneView */

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. The person never chooses nor turns anything on, and it never opens the automator:
 * the cable shows the phone, or the phone's own pictures over Wi-Fi.
 * @param {{ connection?: 'usb' | 'wifi' }} phone @returns {IphoneView}
 */
export function iphoneView({ connection }) {
  return connection === 'usb' ? 'cable' : 'wifi';
}
