// @ts-check
const GIB = 1024 ** 3;
/** A video never takes the disk below what builds and the system need; a screenshot or a log file only has to fit, with a small margin. */
export const VIDEO_MIN_FREE_BYTES = 5 * GIB;
export const FILE_MARGIN_BYTES = 64 * 1024 ** 2;

/**
 * The error a save would raise for lack of room, or `undefined` when it fits.
 * @param {{ free: number, bytes: number, video: boolean }} save
 * @returns {'DISK_SPACE_CRITICAL' | 'DISK_FULL' | undefined}
 */
export function saveRoomError({ free, bytes, video }) {
  if (video) return free - bytes < VIDEO_MIN_FREE_BYTES ? 'DISK_SPACE_CRITICAL' : undefined;
  return free - bytes < FILE_MARGIN_BYTES ? 'DISK_FULL' : undefined;
}
