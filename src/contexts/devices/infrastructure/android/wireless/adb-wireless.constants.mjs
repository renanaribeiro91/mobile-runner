// @ts-check
export const ASK_MS = 500;
/** A phone is heard within a second or two; one that just left the cable takes a little more. */
export const LOOK_TRIES = 4;
/** Asking more often finds nothing new and only costs the network. */
export const AGAIN_MS = 2000;
/** A person who asks to search again waits at most this long: what is heard later enters the list by itself. */
export const ANSWER_MS = 2500;
