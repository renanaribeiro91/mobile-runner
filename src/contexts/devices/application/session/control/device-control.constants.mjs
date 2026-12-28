// @ts-check
/** What an agent can ask of a device, by meaning. An adapter implements an op by having a method of the same name: that is all `capabilities` reads. */
export const OPS = ['observe', 'tap', 'long_press', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press', 'navigate', 'screenshot'];
export const CHANGING = new Set(OPS.filter(op => !['observe', 'screenshot'].includes(op)));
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
/** For this long after an action the next screen may still be opening: a name that is not there yet is looked for again, at most this many times. */
export const OPENING_MS = 3000;
export const OPENING_LOOKS = 20;
/** Looks in a row at the same screen after which what is out of view is looked at too. */
export const STILL_LOOKS = 3;
/** Readings in a row a wait may lose before the control is told as failing. */
export const LOST_READINGS = 3;
export const INERT_ROLES = new Set(['img', 'heading', 'text']);
/** How much of the screen a wait that ran out of time shows. */
export const TIMEOUT_NODES = 60;
/** A reading this slow is worth using twice: one just made serves as the "before" of the next touch, or as the first look of a wait, while it is this fresh. */
export const SLOW_READING_MS = 1000;
export const FRESH_MS = 4000;
/** A reading begun this long after the last action shows the screen already in place. */
export const SETTLED_MS = 1000;
/** A touch that seems to have changed nothing is looked at once more when the first look came sooner than this. */
export const EARLY_LOOK_MS = 800;
/** How long a wait lasts when nobody says, and at most; while the app itself shows it is working, it goes on up to the most, a little at a time. */
export const WAIT_MS = 10000;
export const LONGEST_WAIT_MS = 60000;
export const WORKING_MS = 2000;
/** How long an action waits for the text it expects. */
export const EXPECT_MS = 8000;
/** A dialog that asks for an answer and a screen that has stood still this long under it: what is waited for will not come by itself. */
export const DIALOG_STILL_MS = 5000;
/** Steps in one call: how long they may take together, and how much of the final screen is told. */
export const FLOW_MS = 180000;
export const FLOW_NODES = 60;
