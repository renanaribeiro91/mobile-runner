// @ts-check

/** @typedef {'cable' | 'automator' | 'wifi'} IphoneView */

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. The person never chooses nor turns anything on, and it never opens the automator:
 * the cable shows the phone, or the phone's own pictures over Wi-Fi. Only a session whose automator is already open, for a touch or for the agent, is seen through it.
 * @param {{ connection?: 'usb' | 'wifi', automator?: boolean }} phone @returns {IphoneView}
 */
export function iphoneView({ connection, automator = false }) {
  if (automator) return 'automator';
  return connection === 'usb' ? 'cable' : 'wifi';
}
