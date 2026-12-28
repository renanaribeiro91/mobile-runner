/** `avc1.PPCCLL` from the first SPS, or null when the chunk carries none. */
export function codecFromSps(nal: Uint8Array): string | null {
  const offset = nal[2] === 1 ? 3 : 4;
  if ((nal[offset] & 0x1f) !== 7 || nal.length < offset + 4) return null;
  return `avc1.${[1, 2, 3].map(i => nal[offset + i].toString(16).padStart(2, '0')).join('')}`;
}
