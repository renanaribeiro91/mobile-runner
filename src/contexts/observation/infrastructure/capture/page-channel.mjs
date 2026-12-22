// @ts-check
/**
 * One connection to a page, shared by whoever needs it (the collector that records, the controller that acts): everyone sends
 * through `command` and every subscriber sees every event. A WebKit page may take only one inspector, so nobody opens a second.
 * @param {(method: string, params?: object) => Promise<any>} command
 */
export function createPageChannel(command) {
  const handlers = new Set();
  return {
    command,
    /** @param {(method: string, params: any) => void} handler @returns {() => void} */
    subscribe(handler) { handlers.add(handler); return () => { handlers.delete(handler); }; },
    /** @param {string} method @param {any} params */
    dispatch(method, params) { for (const handler of [...handlers]) { try { handler(method, params); } catch { /* one subscriber failing must not starve the others */ } } },
  };
}
