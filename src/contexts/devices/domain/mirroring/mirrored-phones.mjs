// @ts-check
import { UNREACHABLE_STATES } from '../identity/view/device-view.constants.mjs';
import { notReadyReason } from '../identity/view/device-view.mjs';

/** @typedef {{ id: string, name: string, state: string, connection?: 'usb' | 'wifi', direct?: boolean, physical?: boolean }} Target */
/** @typedef {{ id: string, platform: 'android' | 'ios', name: string, connection?: 'usb' | 'wifi', direct?: boolean, ready: boolean, missing?: string, away?: boolean }} Phone `away`: this computer knows it and does not see it now */
/** @typedef {{ id: string, platform: 'android' | 'ios', name: string }} SavedPhone */

/** Whether the phone is out of sight: one on the cable that does not answer is still there, and lacks a step. @param {Target} target */
const isAway = ({ state, connection }) => connection !== 'usb' && UNREACHABLE_STATES.includes(state);

/** What the person chooses from: the phones this computer sees now and, apart, the ones already used here that are out of reach. @param {Phone[]} phones @param {SavedPhone[]} saved */
export function phonesInReach(phones, saved) {
  const here = phones.filter(phone => !phone.away);
  return { phones: here, saved: saved.filter(item => !here.some(phone => phone.id === item.id)) };
}

/**
 * What in this computer, and not in a phone, keeps the phones away: no local network, or an Android heard there that this computer cannot talk to (firewall, permission of the system, a network that keeps devices apart).
 * Said only with a sign of it and someone missing: a phone seen on the Wi-Fi proves the network works, and a stranger's Android is nobody's problem.
 * @param {{ phones: Phone[], saved: SavedPhone[] }} found @param {{ network: boolean, blocked: boolean }} signs @returns {'offline' | 'blocked' | undefined}
 */
export function computerProblem({ phones, saved }, { network, blocked }) {
  if (phones.some(phone => phone.connection === 'wifi') || (phones.length && !saved.length)) return undefined;
  if (!network) return 'offline';
  return blocked && saved.some(phone => phone.platform === 'android') ? 'blocked' : undefined;
}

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
    return { id: target.id, platform, name: target.name.replaceAll('_', ' '), ...(target.connection ? { connection: target.connection } : {}), ...(target.direct ? { direct: true } : {}), ready: !missing, ...(missing ? { missing } : {}), ...(isAway(target) ? { away: true } : {}) };
  };
  return [...ios.filter(target => target.physical).map(phone('ios')), ...android.filter(target => target.physical).map(phone('android'))]
    .sort((a, b) => Number(b.ready) - Number(a.ready));
}
