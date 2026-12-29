// @ts-check
import { notReadyReason } from '../identity/view/device-view.mjs';

/** @typedef {{ id: string, name: string, state: string, connection?: 'usb' | 'wifi', direct?: boolean, physical?: boolean }} Target */
/** @typedef {{ id: string, platform: 'android' | 'ios', name: string, connection?: 'usb' | 'wifi', direct?: boolean, ready: boolean, missing?: string }} Phone */

/** The phones a person means by an id, a name ("S23") or a kind ("iphone", "android"); every one of them when nothing was said. @template {Phone} T @param {T[]} phones @param {string} [said] @returns {T[]} */
export function phonesMeant(phones, said) {
  const text = said?.trim().toLowerCase();
  if (!text) return phones;
  const exact = phones.filter(phone => phone.id.toLowerCase() === text || phone.name.toLowerCase() === text);
  if (exact.length) return exact;
  const named = phones.filter(phone => phone.name.toLowerCase().includes(text));
  return named.length ? named : phones.filter(phone => text === (phone.platform === 'ios' ? 'iphone' : 'android') || text === phone.platform);
}

/** The real phones this computer sees, each ready to be mirrored or saying what it lacks. An emulator or Simulator is not a phone. @param {{ android?: Target[], ios?: Target[] }} seen @returns {Phone[]} */
export function mirroredPhones({ android = [], ios = [] }) {
  const phone = (/** @type {'android' | 'ios'} */ platform) => (/** @type {Target} */ target) => {
    const missing = notReadyReason(target.state);
    return { id: target.id, platform, name: target.name.replaceAll('_', ' '), ...(target.connection ? { connection: target.connection } : {}), ...(target.direct ? { direct: true } : {}), ready: !missing, ...(missing ? { missing } : {}) };
  };
  return [...ios.filter(target => target.physical).map(phone('ios')), ...android.filter(target => target.physical).map(phone('android'))]
    .sort((a, b) => Number(b.ready) - Number(a.ready));
}
