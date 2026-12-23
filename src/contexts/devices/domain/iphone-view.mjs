// @ts-check

/** @typedef {'cable' | 'automator' | 'mirroring'} IphoneView */

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. The person never chooses nor turns anything on.
 * A session is also touched (`touch`), so its automator shows it once ready. Else the cable shows the phone by itself. Over Wi-Fi a session opens its automator, and the Mirroring page
 * starts with Apple's iPhone Mirroring app, which holds one phone at a time: taken or showing nothing (`appleBusy`), the automator takes its place. One that cannot open (`automatorFailed`) leaves Apple's app.
 * @param {{ connection?: 'usb' | 'wifi', automator?: boolean, touch?: boolean, appleBusy?: boolean, automatorFailed?: boolean }} phone @returns {IphoneView}
 */
export function iphoneView({ connection, automator = false, touch = false, appleBusy = false, automatorFailed = false }) {
  if (touch && automator) return 'automator';
  if (connection === 'usb') return 'cable';
  if (automatorFailed) return 'mirroring';
  return automator || touch || appleBusy ? 'automator' : 'mirroring';
}
