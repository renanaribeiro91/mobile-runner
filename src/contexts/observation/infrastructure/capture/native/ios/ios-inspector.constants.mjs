export const POLL_MS = 2000;
// Nothing tells when an app opens its inspector, so it is looked for again, each time a little later (up to this many times `pollMs`) while it does not attach; a change of what is found (the app opened, its page appeared) goes back to `pollMs`.
export const BACKOFF_FACTOR = 2;
export const COMMAND_TIMEOUT_MS = 5000;
