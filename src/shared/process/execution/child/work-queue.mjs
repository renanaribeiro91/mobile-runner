// @ts-check

/** Work done one at a time, in the order it was asked; a failure goes to who asked and never stops the next. */
export function createWorkQueue() {
  /** @type {Promise<unknown>} */
  let last = Promise.resolve();
  return {
    /** @param {() => Promise<any>} work @returns {Promise<any>} */
    run(work) {
      const done = last.then(work, work);
      last = done.catch(() => {});
      return done;
    },
    idle: () => last,
  };
}
