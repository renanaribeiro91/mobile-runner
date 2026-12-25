export const WATCH_ATTACH_MS = 120;
export const MAX_QUEUED = 10000;
/** Git worked in the folder while a file was being read: never leaves this module, the file is simply read again. */
export const SOURCE_MOVED = new Error('source moved');
