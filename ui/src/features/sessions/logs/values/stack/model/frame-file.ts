/** The file of a frame, where it is read first: the folders stay in the tooltip. */
export const fileOf = (url: string) => url.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? url;
