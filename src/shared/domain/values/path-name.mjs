// @ts-check
/** The last name of a path, written the Mac/Linux way or the Windows way. @param {string} path */
export const pathName = path => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
