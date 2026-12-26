// @ts-check
/** The commands a page connection sent and still waits the answer of, by id. */
export function createPendingCalls() {
  /** @type {Map<number, { resolve: (value: any) => void, reject: (error: Error) => void }>} */
  const waiting = new Map();
  return {
    /** @param {number} id @param {{ resolve: (value: any) => void, reject: (error: Error) => void }} call */
    add(id, call) { waiting.set(id, call); },
    drop(/** @type {number} */ id) { waiting.delete(id); },
    /** A protocol reply: `{ id, result }` or `{ id, error }`. @param {any} message */
    answer(message) {
      const call = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) call?.reject(new Error(message.error.message)); else call?.resolve(message.result);
    },
    /** The connection is gone: nothing sent will be answered. @param {() => Error} reason */
    failAll(reason) { for (const call of waiting.values()) call.reject(reason()); waiting.clear(); },
  };
}
