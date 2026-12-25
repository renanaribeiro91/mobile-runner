// @ts-check
/** Writes a file that must not exist yet, readable only by the person. */
export const NEW_FILE = { flag: 'wx', mode: 0o600 };
