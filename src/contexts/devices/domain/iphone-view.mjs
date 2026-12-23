// @ts-check

/** @typedef {'cable' | 'automator' | 'mirroring' | 'choose'} IphoneView */

/**
 * How the screen of a real iPhone is seen, the one rule for a session and for the Mirroring page. Seeing never opens the automator: the cable shows the phone by itself,
 * and over Wi-Fi the picture comes from an automator already open there or asked for by the person (`automator`), else from Apple's iPhone Mirroring app, which holds
 * one phone at a time (`mirroringBusy`): then the person chooses between the cable and the automator.
 * @param {{ connection?: 'usb' | 'wifi', automator?: boolean, mirroringBusy?: boolean }} phone @returns {IphoneView}
 */
export function iphoneView({ connection, automator = false, mirroringBusy = false }) {
  if (connection === 'usb') return 'cable';
  if (automator) return 'automator';
  return mirroringBusy ? 'choose' : 'mirroring';
}
