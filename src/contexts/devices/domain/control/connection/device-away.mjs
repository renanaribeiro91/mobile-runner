// @ts-check
import { LOST } from './device-away.constants.mjs';

export const connectionLost = (/** @type {any} */ error) => LOST.has(error?.code);

/** A cable or a network is only between this computer and a phone: a virtual device lives in the computer. */
export const goesAway = (/** @type {string | undefined} */ platform, /** @type {string | undefined} */ id) => Boolean(id) && (platform === 'ios' ? /** @type {string} */ (id).startsWith('iphone:') : !/^(?:emulator-|avd:)/.test(/** @type {string} */ (id)));
