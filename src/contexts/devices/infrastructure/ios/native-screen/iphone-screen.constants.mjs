// @ts-check
/** The program says it is there every second, still screen or not. */
export const SILENT_MS = 6000;
/** The first picture took about a second over Wi-Fi. */
export const FIRST_MS = 15000;
/** An iPhone that could not be shown this way is shown another way for this long before it is tried again. */
export const REST_MS = 300000;
/** The parts the program writes: 4 bytes of length, the kind and the content. */
export const HEADER = 5;
export const SIZE = 1;
export const COMPLETE = 2;
