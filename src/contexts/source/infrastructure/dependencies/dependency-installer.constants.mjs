export const INSTALLER_CACHES = ['npm-cache', 'yarn-cache', 'yarn-berry', 'pnpm-store', 'pnpm-cache'];
/** Below this the install cannot finish; stopping here spares the minutes npm spends failing file by file. */
export const INSTALL_MIN_FREE_BYTES = 256 * 1024 ** 2;
export const DISK_CHECK_MS = 3000;
// The installer's pointers to its own debug files under the Runner's cache, not part of the cause.
export const INSTALLER_POINTER = /^(?:A complete log of this run|For a full report see|\/\S+\.(?:log|txt)$)/;
