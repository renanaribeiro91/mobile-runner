// @ts-check
/** A name as DNS writes it: each label after its length, without the closing zero. */
export const encodedLabels = (/** @type {string} */ name) => Buffer.concat(name.split('.').filter(Boolean).map(label => Buffer.concat([Buffer.from([label.length]), Buffer.from(label)])));
