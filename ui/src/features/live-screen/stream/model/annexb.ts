import { HEVC_FIRST, HEVC_HEADER } from '../constants/annexb.constants.ts';

const byte = (value: number) => value.toString(16).padStart(2, '0');

/** `avc1.PPCCLL` from the first SPS, or null when the chunk carries none. */
function avcOf(nal: Uint8Array): string | null {
  const offset = nal[2] === 1 ? 3 : 4;
  if ((nal[offset] & 0x1f) !== 7 || nal.length < offset + 4) return null;
  return `avc1.${[1, 2, 3].map(i => byte(nal[offset + i])).join('')}`;
}

/** Up to `count` bytes of a unit, without the 3 that keeps a start code from appearing in it. */
function plain(unit: Uint8Array, count: number): number[] {
  const out: number[] = [];
  for (let at = 0, zeros = 0; at < unit.length && out.length < count; at++) {
    if (zeros >= 2 && unit[at] === 3) { zeros = 0; continue; }
    zeros = unit[at] ? 0 : zeros + 1; out.push(unit[at]);
  }
  return out;
}

/** `hev1.…` from the profile, tier and level the SPS says (ISO 14496-15, annex E), or null when the picture does not start as HEVC does. */
function hevcOf(picture: Uint8Array): string | null {
  const start = picture[2] === 1 ? 3 : 4;
  if (((picture[start] >> 1) & 0x3f) !== HEVC_FIRST || picture[start + 1] !== 1) return null;
  for (let at = start; at < picture.length - 5; at++) {
    if (picture[at] || picture[at + 1] || picture[at + 2] !== 1 || ((picture[at + 3] >> 1) & 0x3f) !== HEVC_HEADER) continue;
    const [profile, ...rest] = plain(picture.subarray(at + 6), 12);
    if (rest.length < 11) return null;
    let fits = 0;
    for (let bit = 0; bit < 32; bit++) if (rest[bit >> 3] & (0x80 >> (bit & 7))) fits += 2 ** bit;
    const limits = rest.slice(4, 10);
    while (limits.length && !limits[limits.length - 1]) limits.pop();
    return ['hev1', `${['', 'A', 'B', 'C'][profile >> 6]}${profile & 0x1f}`, fits.toString(16), `${profile & 0x20 ? 'H' : 'L'}${rest[10]}`, ...limits.map(value => value.toString(16))].join('.');
  }
  return null;
}

/** The codec a complete picture is in, as the browser's decoder names it, or null when the picture does not say it. */
export const codecOf = (picture: Uint8Array): string | null => avcOf(picture) ?? hevcOf(picture);
