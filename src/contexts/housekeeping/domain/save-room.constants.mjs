// @ts-check
export const GIB = 1024 ** 3;
/** A video never takes the disk below what builds and the system need; a screenshot or a log file only has to fit, with a small margin. */
export const VIDEO_MIN_FREE_BYTES = 5 * GIB;
export const FILE_MARGIN_BYTES = 64 * 1024 ** 2;
