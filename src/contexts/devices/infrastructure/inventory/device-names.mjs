// @ts-check
/**
 * Maker and model of each physical Android in the list: asked once and kept while it stays listed; an answer that fails or says nothing is asked again after a growing wait, never in a tight loop.
 * @param {{ identity: (serial: string) => Promise<{ manufacturer: string | null, model: string | null } | null>, retryMs: number, connected: (serial: string) => boolean, onName: () => void }} deps
 */
export function createDeviceNames({ identity, retryMs, connected, onName }) {
  const makers = new Map();
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const retries = new Map();
  let generation = 0;

  function read(/** @type {string} */ serial, /** @type {number} */ attempt) {
    makers.set(serial, null);
    const mine = generation;
    const retry = () => {
      if (mine !== generation || !connected(serial)) return;
      retries.set(serial, setTimeout(() => { retries.delete(serial); if (mine === generation) read(serial, attempt + 1); }, Math.min(retryMs * 2 ** (attempt - 1), Math.max(300000, retryMs))));
    };
    void identity(serial).then(who => { if (mine !== generation) return; if (who) { makers.set(serial, who); onName(); } else retry(); }, () => { if (mine === generation) retry(); });
  }

  const forget = (/** @type {string} */ serial) => { makers.delete(serial); clearTimeout(retries.get(serial)); retries.delete(serial); };

  return {
    of: (/** @type {string} */ serial) => makers.get(serial),
    /** Drops the names of phones that left and asks those that arrived. @param {{ serial: string, state: string }[]} list */
    follow(list) {
      for (const serial of [...makers.keys()]) if (!list.some(item => item.serial === serial)) forget(serial);
      for (const item of list) if (item.state === 'device' && !item.serial.startsWith('emulator-') && !makers.has(item.serial)) read(item.serial, 1);
    },
    /** Forgets all; answers still on their way are dropped. */
    clear() { generation++; for (const serial of [...makers.keys()]) forget(serial); },
  };
}
