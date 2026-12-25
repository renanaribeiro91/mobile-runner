// @ts-check
/** Runs what it is given one at a time, in the order asked; a failure never stops the ones after it. */
export function createSerialQueue() {
  let tail = Promise.resolve();
  return (/** @type {() => Promise<any>} */ work) => { const next = tail.then(work, work); tail = next.then(() => {}, () => {}); return next; };
}
