// @ts-check
import { isNewer } from '../../../../shared/domain/values/order/version-order.mjs';
import { xcodeServes } from './capacitor-needs.mjs';
import { asksForScenes } from './ios-scenes.mjs';
import { VERSION_CASES } from './version-cases.constants.mjs';

/** @typedef {{ code: string, severity: 'info' | 'warn', message: string, guide?: string }} VersionNotice */

/** A case as the screens show it before the start. @param {string} code @param {any} [facts] @returns {VersionNotice} */
export function versionNotice(code, facts = {}) {
  const { severity, before, guide } = VERSION_CASES[code];
  return { code, severity, message: before?.(facts) ?? '', ...(guide ? { guide } : {}) };
}

/** The same case as the session's log tells it when it happens: severity, code and text. @param {string} code @param {any} [facts] @returns {['info' | 'warn', string, string]} */
export function versionNote(code, facts = {}) {
  const { severity, before, log = before } = VERSION_CASES[code];
  return [severity, code, log?.(facts) ?? ''];
}

/**
 * What an iPhone project and this Mac's Xcode disagree on, from what each really is. A fact that could not be read says nothing.
 * @param {{ xcode?: { xcode: number } | null, scenes?: 'adoptable' | 'own-window' | null }} project
 * @param {string} version of this Mac's Xcode @returns {VersionNotice[]}
 */
export function iosNotices({ xcode = null, scenes = null }, version) {
  const notices = [];
  if (!xcodeServes(version, xcode)) notices.push(versionNotice('XCODE_PROJECT_VERSION', { need: xcode?.xcode, have: version }));
  if (scenes && asksForScenes(version)) notices.push(versionNotice(scenes === 'adoptable' ? 'IOS_SCENES_ADOPTED' : 'IOS_SCENES_OWED'));
  return notices;
}

/**
 * Whether the chosen device is older than the app accepts; the app an iPhone gets is never for less than this Mac's Xcode compiles for.
 * @param {{ minSdk?: number | null, minIos?: string | null, oldest?: string | null }} app @param {{ name?: string, sdk?: number | null, osVersion?: string | null }} device @returns {VersionNotice[]}
 */
export function deviceNotices({ minSdk = null, minIos = null, oldest = null }, { name = 'o aparelho', sdk = null, osVersion = null }) {
  if (minSdk && sdk && sdk < minSdk) return [versionNotice('DEVICE_SYSTEM_OLD', { need: `Android API ${minSdk}`, have: `API ${sdk}`, device: name })];
  const need = minIos && oldest && isNewer(oldest, minIos) ? oldest : minIos;
  return need && osVersion && isNewer(need, osVersion) ? [versionNotice('DEVICE_SYSTEM_OLD', { need: `iOS ${need}`, have: `iOS ${osVersion}`, device: name })] : [];
}
