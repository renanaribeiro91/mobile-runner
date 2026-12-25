// @ts-check

/** Who hears of something: one that fails never keeps the others, nor who tells, from going on. @template {any[]} A */
export function createListeners() {
  /** @type {Set<(...news: A) => unknown>} */
  const listeners = new Set();
  return {
    /** Answers how to stop hearing. @param {(...news: A) => unknown} listener @returns {() => void} */
    add(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    /** @param {A} news */
    tell(...news) { for (const listener of [...listeners]) try { listener(...news); } catch { /* the others still hear */ } },
  };
}
