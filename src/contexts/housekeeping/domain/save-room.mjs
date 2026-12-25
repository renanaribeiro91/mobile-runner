// @ts-check
import { VIDEO_MIN_FREE_BYTES, FILE_MARGIN_BYTES } from './save-room.constants.mjs';

/**
 * The error a save would raise for lack of room, or `undefined` when it fits.
 * @param {{ free: number, bytes: number, video: boolean }} save
 * @returns {'DISK_SPACE_CRITICAL' | 'DISK_FULL' | undefined}
 */
export function saveRoomError({ free, bytes, video }) {
  if (video) return free - bytes < VIDEO_MIN_FREE_BYTES ? 'DISK_SPACE_CRITICAL' : undefined;
  return free - bytes < FILE_MARGIN_BYTES ? 'DISK_FULL' : undefined;
}
