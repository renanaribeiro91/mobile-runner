// @ts-check
/** The codec's id, before everything else. */
export const FIRST_BYTES = 4;
export const HEADER_BYTES = 12;
export const SESSION = 1n << 63n;
export const CONFIG = 1n << 62n;
export const KEY = 1n << 61n;
export const TIME = KEY - 1n;
export const MAX_PACKET = 32 * 1024 * 1024;
