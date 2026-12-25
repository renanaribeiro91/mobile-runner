// @ts-check
import { TYPE_INJECT_TOUCH_EVENT, ACTION, FINGER_ID, MESSAGE_BYTES } from './touch-injector.constants.mjs';

/**
 * One touch event in the scrcpy control protocol, big-endian, 32 bytes:
 * type u8 | action u8 | pointerId i64 | x i32 | y i32 | screenWidth u16 | screenHeight u16 | pressure u16 (fixed point, 0xffff = 1.0) | actionButton i32 | buttons i32.
 * The screen size is only compared with the video size, and there is no video here: the server takes x and y as device pixels.
 * @param {'down' | 'move' | 'up' | 'cancel'} phase
 */
export function encodeTouch(phase, /** @type {number} */ x, /** @type {number} */ y) {
  const message = Buffer.alloc(MESSAGE_BYTES);
  message.writeUInt8(TYPE_INJECT_TOUCH_EVENT, 0);
  message.writeUInt8(ACTION[phase], 1);
  message.writeBigInt64BE(FINGER_ID, 2);
  message.writeInt32BE(Math.round(x), 10);
  message.writeInt32BE(Math.round(y), 14);
  message.writeUInt16BE(phase === 'up' || phase === 'cancel' ? 0 : 0xffff, 22);
  return message;
}
