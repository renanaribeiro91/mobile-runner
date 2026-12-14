/** One decodable H.264 access unit in Annex B form (start codes kept), as WebCodecs expects without a description. */
export type AccessUnit = { key: boolean; data: Uint8Array };

const startCodeAt = (bytes: Uint8Array, i: number) => bytes[i] === 0 && bytes[i + 1] === 0 && (bytes[i + 2] === 1 || (bytes[i + 2] === 0 && bytes[i + 3] === 1));

/** `avc1.PPCCLL` from the first SPS, or null when the chunk carries none. */
export function codecFromSps(nal: Uint8Array): string | null {
  const offset = nal[2] === 1 ? 3 : 4;
  if ((nal[offset] & 0x1f) !== 7 || nal.length < offset + 4) return null;
  return `avc1.${[1, 2, 3].map(i => nal[offset + i].toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Splits a byte stream into NAL units and groups them into access units: SPS/PPS travel with the
 * next IDR slice. Bytes after the last start code stay buffered until more data or flush().
 */
export function createAnnexBParser(onUnit: (unit: AccessUnit) => void, onCodec: (codec: string) => void) {
  let buffer = new Uint8Array(0);
  let parameters: Uint8Array[] = [];
  const emitNal = (nal: Uint8Array) => {
    const type = nal[nal[2] === 1 ? 3 : 4] & 0x1f;
    if (type === 7) { const codec = codecFromSps(nal); if (codec) onCodec(codec); }
    if (type === 7 || type === 8) { parameters.push(nal); return; }
    if (type !== 1 && type !== 5) return; // SEI, AUD and others are not needed to show the picture
    const parts = type === 5 ? [...parameters, nal] : [nal];
    if (type === 5) parameters = [];
    const data = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
    let at = 0; for (const part of parts) { data.set(part, at); at += part.length; }
    onUnit({ key: type === 5, data });
  };
  return {
    push(chunk: Uint8Array) {
      const joined = new Uint8Array(buffer.length + chunk.length);
      joined.set(buffer); joined.set(chunk, buffer.length);
      let last = -1;
      for (let i = 0; i + 3 < joined.length; i++) {
        if (!startCodeAt(joined, i)) continue;
        if (last >= 0) emitNal(joined.subarray(last, i));
        last = i; i += 2;
      }
      buffer = last >= 0 ? joined.slice(last) : joined;
    },
    /** The device sends nothing while the screen is still, so the last frame is released on a short idle. */
    flush() { if (buffer.length > 4 && startCodeAt(buffer, 0)) emitNal(buffer); buffer = new Uint8Array(0); },
  };
}
