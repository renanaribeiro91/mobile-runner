export const INSTALL_WAIT_MS = 4 * 60 * 1000;
/** Large downloads on a slow network take hours: one that stalls is ended by its own idle watch, and this only ends what was forgotten. */
export const INSTALL_LIMIT_MS = 12 * 60 * 60 * 1000;
export const LIMITS_MS = { node: 10 * 60 * 1000 };
/** What the App Store brings: the lines of Ajustes that follow it. */
export const STORE_TOOLS = ['xcode', 'xcode-update'];
