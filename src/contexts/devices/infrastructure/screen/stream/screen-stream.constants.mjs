// @ts-check
/** What the phone's encoder is asked for, best first: a connection that falls behind gets the next one. The cable carries the first; the Wi-Fi starts at the second. */
export const QUALITIES = [
  { size: 1920, bits: 8_000_000, fps: 60 },
  { size: 1280, bits: 4_000_000, fps: 60 },
  { size: 1280, bits: 2_000_000, fps: 30 },
  { size: 1024, bits: 1_000_000, fps: 30 },
];
/** Seconds between complete pictures: a decoder that lost its way finds it again within this. */
export const KEY_SECONDS = 2;
/** A picture this much later than the quickest one, for this long, is a queue: starting again drops it. */
export const LATE_MS = 700;
export const LATE_FOR_MS = 1500;
/** A lighter video goes back up after this long, doubled each time it falls behind, and only while the screen is still, when starting again shows nothing. */
export const BETTER_AFTER_MS = 15_000;
/** A still screen sends nothing: past this silence the phone is asked whether it is there. */
export const SILENT_MS = 3000;
export const ANSWER_MS = 4000;
/** A video that lasted this long was working; one that ends sooner this many times in a row says why it cannot. */
export const WORKED_MS = 3000;
export const TRIES = 3;
export const AGAIN_MS = 100;
