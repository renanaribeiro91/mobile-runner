export const MAX_PIXELS = 8192;
/** The last picture stays while the stream opens again; past this it no longer passes for a live one. */
export const STALE_MS = 3000;
/** Leaving the window for a moment (another app, another screen in front) does not stop the picture: coming back within this finds it live. */
export const AWAY_MS = 60_000;
