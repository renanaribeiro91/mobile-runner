// @ts-check

/** @typedef {'cable' | 'automator' | 'mirroring'} IphoneView */

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. The person never chooses nor turns anything on.
 * A session is also touched (`touch`), so its automator shows it once ready. Else the cable shows the phone by itself. Over Wi-Fi the automator opens, in seconds and asking nothing of the person;
 * one that cannot open (`automatorFailed`) leaves Apple's iPhone Mirroring app, which needs the phone locked and its window open.
 * @param {{ connection?: 'usb' | 'wifi', automator?: boolean, touch?: boolean, automatorFailed?: boolean }} phone @returns {IphoneView}
 */
export function iphoneView({ connection, automator = false, touch = false, automatorFailed = false }) {
  if (touch && automator) return 'automator';
  if (connection === 'usb') return 'cable';
  return automatorFailed ? 'mirroring' : 'automator';
}
