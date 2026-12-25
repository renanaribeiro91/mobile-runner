export const MAX_LINES = 1000;
export const MAX_LINE_BYTES = 16384;
export const KEPT_LINES = 5;
/** The builder's own verdict that the first build failed: a watching server stays up without the app, so waiting for it is pointless. */
export const BUILD_FAILED = /^(?:✖ )?Failed to compile|^Application bundle generation failed/;
