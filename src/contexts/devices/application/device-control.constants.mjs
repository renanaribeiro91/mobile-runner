// @ts-check
// Typed text often lives where the tree cannot read it (closed shadow roots, secure fields): an unchanged tree does not prove nothing happened.
export const TEXT_OPS = new Set(['type', 'clear']);
export const SESSION_SOURCES = { web: 'web', native: 'native', ocr: 'native' };
export const MAX_SCROLLS = 30;
export const OFFERED = 10;
export const SIGNATURE_SCOPE = { scope: 'viewport' };
// A touch lands at the centre of its element: when the on-screen keyboard is drawn over that point the touch would press a key instead.
export const TOUCHES = new Set(['tap', 'long_press', 'type', 'clear']);
export const KEYBOARD_SETTLE_MS = 500;
export const FIRST_LOOK_MS = 100;
/** Readings in a row a wait may lose before the control is told as failing. */
/** For this long after an action the next screen may still be opening: a name that is not there yet is looked for again, at most this many times. */
export const OPENING_MS = 3000;
export const OPENING_LOOKS = 20;
export const LOST_READINGS = 3;
export const INERT_ROLES = new Set(['img', 'heading', 'text']);
/** How much of the screen a wait that ran out of time shows. */
export const TIMEOUT_NODES = 60;
