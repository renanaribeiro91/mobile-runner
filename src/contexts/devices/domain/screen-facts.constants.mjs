// @ts-check
/** How much of a change is told: enough to know which screen opened, never the whole screen again. */
export const CHANGE_NAMES = 6;
export const CHANGE_TEXT = 60;
/** What changes by itself on a still screen: a clock, a countdown, a battery percentage. */
export const TICKING = /^\d{1,2}:\d{2}(:\d{2})?(\s?[ap]m)?$|^\d{1,3}\s?%$/i;
/** Words this short tell nothing about which element was meant. */
export const SHORT_WORD = 3;
