// @ts-check
/** The failures that say the connection to the device fell in the middle of something, on any platform: the same step is done again. */
const LOST = new Set(['DEVICE_UNREACHABLE', 'IOS_CONNECTION_LOST', 'IOS_INSTALL_STALLED']);
export const connectionLost = (/** @type {any} */ error) => LOST.has(error?.code);

/** A cable or a network is only between this computer and a phone: a virtual device lives in the computer. */
export const goesAway = (/** @type {string | undefined} */ platform, /** @type {string | undefined} */ id) => Boolean(id) && (platform === 'ios' ? /** @type {string} */ (id).startsWith('iphone:') : !/^(?:emulator-|avd:)/.test(/** @type {string} */ (id)));
