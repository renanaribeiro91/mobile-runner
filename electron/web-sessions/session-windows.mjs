// One browser window per session: every action that needs it (Abrir, Inspecionar, Janela inteira, the agent) goes through here,
// so a second window is never created while one is open, and a window the person closed is forgotten before the next action.
/** @typedef {{ window: any, close: () => void, ready: () => boolean, inspect: (on: boolean) => void, ensureControl: () => void }} SessionBrowser */
/** @param {{ create: (sessionId: string, url: string) => SessionBrowser }} deps */
export function createSessionWindows({ create }) {
  /** @type {Map<string, SessionBrowser>} */
  const open = new Map();
  const get = (/** @type {string} */ id) => {
    const browser = open.get(id);
    if (browser && !browser.window.isDestroyed()) return browser;
    open.delete(id);
    return undefined;
  };
  const ensure = (/** @type {string} */ id, /** @type {string} */ url) => {
    const found = get(id);
    if (found) return found;
    const browser = create(id, url);
    open.set(id, browser);
    browser.window.on('closed', () => { if (open.get(id) === browser) open.delete(id); });
    return browser;
  };
  return {
    get, ensure,
    /** Brings the session's window to the front, restored if it was minimized; opens it only when there is none. */
    show(/** @type {string} */ id, /** @type {string} */ url) {
      const browser = ensure(id, url);
      const { window } = browser;
      if (window.isMinimized()) window.restore();
      if (!window.isVisible()) window.show();
      window.focus();
      return browser;
    },
    close(/** @type {string} */ id) { const browser = open.get(id); open.delete(id); browser?.close(); },
    ids: () => [...open.keys()],
  };
}
