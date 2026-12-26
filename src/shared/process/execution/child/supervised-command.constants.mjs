/** Reuses the existing web adapter's IPC guardian: disconnect tears down the owned process group. */
export const DEFAULT_IDLE_MS = 30 * 60 * 1000;
export const NPM_CODE = /^npm (?:error|ERR!) code ([A-Z][A-Z0-9_]{1,60})$/;
