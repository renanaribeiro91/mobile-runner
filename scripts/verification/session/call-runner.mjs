// @ts-check
/** Asks the Runner through the same channel its window uses. @param {import('playwright').Page} page */
export const callRunner = page => (/** @type {string} */ channel, /** @type {any} */ payload) => page.evaluate(([name, input]) => /** @type {any} */ (window).runner.invoke(name, input), [channel, payload]);
