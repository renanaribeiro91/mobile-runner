// @ts-check
/** A block of text or code; its marks are longer than any inside it. */
export const fence = (/** @type {string} */ text, lang = '') => {
  const ticks = '`'.repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map(run => run.length + 1)));
  return `${ticks}${lang}\n${text}\n${ticks}`;
};
/** The same text, inside the item of a list. */
export const indent = (/** @type {string} */ text) => text.split('\n').map(line => `  ${line}`).join('\n');
export const count = (/** @type {number} */ total, /** @type {string} */ one, /** @type {string} */ many) => `${total} ${total === 1 ? one : many}`;
