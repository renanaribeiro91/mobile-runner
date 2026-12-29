// @ts-check
export const MARK = '.files-shared';
export const MIN_BYTES = 16 * 1024;
export const RECENT_MS = 10 * 60 * 1000;
/** How often a pass asks whether the disk is needed by a session. */
export const WANTED_MS = 2000;
export const PIECE = 256 * 1024;
export const NOT_SHAREABLE = new Set(['ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EINVAL', 'ENOSYS', 'EPERM']);
export const BATCH = 200;
