import { ANY_MOVE, COLOR_PROFILES, FULL_RATIO } from '../constants/picture-order.constants.ts';
import { headerBits, numberBits, unitOf } from './header-bits.ts';

/** The header saying its pictures come in the order they are shown, or null when it already says how they come, or is of a kind not read here. */
function orderedHeader(unit: Uint8Array): Uint8Array | null {
  const { bits, number, place, upTo } = headerBits(unit);
  bits(8);
  const profile = bits(8);
  bits(16); number();
  if (COLOR_PROFILES.includes(profile)) { if (number() === 3) bits(1); number(); number(); bits(1); if (bits(1)) return null; }
  number();
  const order = number();
  if (order === 0) number(); else if (order === 1) return null;
  const pictures = number();
  bits(1); number(); number();
  if (!bits(1)) bits(1);
  bits(1);
  if (bits(1)) for (let side = 0; side < 4; side++) number();
  let before = `${upTo(place())}1${'0'.repeat(8)}`;
  if (bits(1)) {
    if (bits(1) && bits(8) === FULL_RATIO) bits(32);
    if (bits(1)) bits(1);
    if (bits(1)) { bits(4); if (bits(1)) bits(24); }
    if (bits(1)) { number(); number(); }
    if (bits(1)) bits(65);
    if (bits(1) || bits(1)) return null;
    bits(1);
    before = upTo(place());
    if (bits(1)) return null;
  }
  return unitOf(`${before}11${numberBits(0)}${numberBits(0)}${numberBits(ANY_MOVE)}${numberBits(ANY_MOVE)}${numberBits(0)}${numberBits(Math.max(1, pictures))}`);
}

/**
 * A complete picture whose header says that no picture waits for a later one. A phone sends its screen in order, but not every one says so, and then a decoder that uses the graphics card holds
 * four or five pictures back (70 to 90 ms, and the last ones of a screen that stopped never appear). WebRTC rewrites the same field for the same reason.
 */
export function inOrder(picture: Uint8Array): Uint8Array {
  const start = picture[2] === 1 ? 3 : 4;
  if ((picture[start] & 0x1f) !== 7) return picture;
  let end = start;
  while (end < picture.length - 2 && (picture[end] || picture[end + 1] || picture[end + 2] > 1)) end++;
  let header: Uint8Array | null;
  try { header = orderedHeader(picture.subarray(start, end)); } catch { return picture; }
  if (!header) return picture;
  const out = new Uint8Array(start + header.length + picture.length - end);
  out.set(picture.subarray(0, start)); out.set(header, start); out.set(picture.subarray(end), start + header.length);
  return out;
}
