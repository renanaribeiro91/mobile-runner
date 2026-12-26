// @ts-check
/** The failures that say the connection to the device fell in the middle of something, on any platform: the same step is done again. */
export const LOST = new Set(['DEVICE_UNREACHABLE', 'IOS_CONNECTION_LOST', 'IOS_INSTALL_STALLED']);
