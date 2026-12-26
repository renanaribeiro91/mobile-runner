/** Above this a block opens as it came and formatting is one click away (cheap to scroll past, never a frozen window). */
export const FORMAT_LIMIT = 200 * 1024;
/** Above this there is no formatting: the original is the only view. */
export const FORMAT_MAX = 2 * 1024 * 1024;
export const BASE64 = /^[A-Za-z0-9+/_-]{40,}={0,2}$/;
export const FORM = /^[^\s=&?#]+=[^\s&]*(?:&[^\s=&]+=[^\s&]*)*$/;
export const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Failed tries per text: each one scans forward once, so a line full of stray brackets stays a few passes over it, never a frozen list. */
export const JSON_TRIES = 16;
/** Objects pulled out of one line; past this the rest stays text, so the detail opens at once. */
export const JSON_OBJECTS = 50;
