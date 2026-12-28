// @ts-check
export const MDNS = { host: '224.0.0.251', port: 5353 };
export const ADDRESS = 1, POINTER = 12, TEXT = 16, PLACE = 33;
export const IN = 1, FLUSH = 0x8000, ANSWER = 0x8400;
/** How long the others may keep what was announced. */
export const HOST_SECONDS = 120;
/** Told again this often: a phone that missed it, or joined the Wi-Fi later, finds it all the same. */
export const TELL_MS = 5000;
