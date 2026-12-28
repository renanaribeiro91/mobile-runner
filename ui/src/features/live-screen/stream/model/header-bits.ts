/** Reads a unit's header bit by bit, without the bytes H.264 puts in only to keep a start code from appearing. */
export function headerBits(unit: Uint8Array) {
  const bytes: number[] = [];
  for (let i = 0; i < unit.length; i++) if (!(i > 1 && unit[i] === 3 && !unit[i - 1] && !unit[i - 2])) bytes.push(unit[i]);
  let at = 0;
  const bits = (count: number) => { let value = 0; for (; count > 0; count--, at++) { if (at >= bytes.length * 8) throw new RangeError('header'); value = value * 2 + ((bytes[at >> 3] >> (7 - (at & 7))) & 1); } return value; };
  /** A number of the length it says itself (Exp-Golomb). */
  const number = () => { let zeros = 0; while (!bits(1)) zeros++; return 2 ** zeros - 1 + bits(zeros); };
  return { bits, number, place: () => at, upTo: (end: number) => bytes.map(byte => byte.toString(2).padStart(8, '0')).join('').slice(0, end) };
}

/** The same number, written. */
export const numberBits = (value: number) => { const text = (value + 1).toString(2); return '0'.repeat(text.length - 1) + text; };

/** The unit those bits make, closed and with the protecting bytes back. */
export function unitOf(bits: string): Uint8Array {
  const whole = `${bits}1`, out: number[] = [];
  for (let i = 0; i < whole.length; i += 8) {
    const byte = Number.parseInt(whole.slice(i, i + 8).padEnd(8, '0'), 2);
    if (byte < 4 && out.length > 1 && !out[out.length - 1] && !out[out.length - 2]) out.push(3);
    out.push(byte);
  }
  return Uint8Array.from(out);
}
