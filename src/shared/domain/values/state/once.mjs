// @ts-check

/** A notice told once however many times it is asked for (a locked device is announced on install and again on open). @param {((...args: any[]) => unknown) | undefined} notify */
export const once = notify => {
  let told = false;
  return async (/** @type {any[]} */ ...args) => { if (!told) { told = true; await notify?.(...args); } };
};
