import { FAMILIES } from './virtual-devices.constants.mjs';

/**
 * The virtual devices a person can create: the models and systems the Android and Apple tools offer, how the Runner names what it creates,
 * and how it tells its own devices from the person's. No IO: the tools' output comes in as text.
 * @typedef {{ id: string, name: string, family: string, size?: string, systems?: string[] }} DeviceModel
 * @typedef {{ id: string, name: string }} DeviceSystem
 */

export const familyRank = (/** @type {string} */ family) => FAMILIES.indexOf(family);
export const natural = (/** @type {string} */ a, /** @type {string} */ b) => a.localeCompare(b, 'en', { numeric: true });
