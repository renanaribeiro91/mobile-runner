// @ts-check
/** Text as people compare it: accents, case and spacing do not count. */
export const plainText = (/** @type {unknown} */ value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
