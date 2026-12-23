// @ts-check
import { notReadyReason } from './device-view.mjs';

/** @typedef {{ id: string, name: string, state: string, connection?: 'usb' | 'wifi', physical?: boolean }} Target */
/** @typedef {{ id: string, platform: 'android' | 'ios', name: string, connection?: 'usb' | 'wifi', ready: boolean, missing?: string, via?: 'mirroring' }} Phone */

const NO_TEAM = 'Para espelhar mais de um iPhone, entre com a sua conta Apple no Xcode, na aba Contas dos Ajustes, e deixe o Xcode criar o certificado.';

/** Whether seeing this phone opens the Runner's own app (the automator) on it. @param {Phone} phone */
export const needsAutomator = phone => phone.platform === 'ios' && phone.via !== 'mirroring';

/** The phones a person means by an id, a name ("S23") or a kind ("iphone", "android"); every one of them when nothing was said. @template {Phone} T @param {T[]} phones @param {string} [said] @returns {T[]} */
export function phonesMeant(phones, said) {
  const text = said?.trim().toLowerCase();
  if (!text) return phones;
  const exact = phones.filter(phone => phone.id.toLowerCase() === text || phone.name.toLowerCase() === text);
  if (exact.length) return exact;
  const named = phones.filter(phone => phone.name.toLowerCase().includes(text));
  return named.length ? named : phones.filter(phone => text === (phone.platform === 'ios' ? 'iphone' : 'android') || text === phone.platform);
}

/**
 * The real phones this computer sees, each ready to be mirrored or saying what it lacks. An emulator or Simulator is not a phone.
 * An iPhone is shown by the Runner's own agent, which needs an Apple team on this Mac; without one the iPhone Mirroring app shows it, but that app holds one iPhone at a time.
 * @param {{ android?: Target[], ios?: Target[], signed?: boolean }} seen @returns {Phone[]}
 */
export function mirroredPhones({ android = [], ios = [], signed = true }) {
  const phone = (/** @type {'android' | 'ios'} */ platform) => (/** @type {Target} */ target) => {
    const missing = notReadyReason(target.state) ?? (platform === 'ios' && !signed && reachable > 1 ? NO_TEAM : undefined);
    return { id: target.id, platform, name: target.name.replaceAll('_', ' '), ...(target.connection ? { connection: target.connection } : {}),
      ready: !missing, ...(missing ? { missing } : {}), ...(platform === 'ios' && !signed && !missing ? { via: /** @type {const} */ ('mirroring') } : {}) };
  };
  const reachable = ios.filter(target => target.physical && !notReadyReason(target.state)).length;
  return [...ios.filter(target => target.physical).map(phone('ios')), ...android.filter(target => target.physical).map(phone('android'))]
    .sort((a, b) => Number(b.ready) - Number(a.ready));
}
