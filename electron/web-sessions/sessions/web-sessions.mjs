// @ts-check
import { createSessionWindows } from '../browser/session-windows.mjs';
import { isRunning } from '../../../src/shared/domain/sessions/states/session-states.mjs';

/** The web sessions in progress and the Runner window each one opens in, which records the app's console and requests while the session runs. */
export function createWebSessions({ open }) {
  /** @type {Map<string, string>} */
  const idByOrigin = new Map();
  /** @type {Map<string, string>} */
  const urls = new Map();
  const pages = new WeakSet();
  const windows = createSessionWindows({ create: (id, url) => {
    const browser = open(id, url);
    pages.add(browser.window.webContents);
    return browser;
  } });
  const closeWindows = () => { for (const id of windows.ids()) windows.close(id); };
  const readyWindow = (/** @type {any} */ browser) => browser?.ready() ? browser.window : null;
  /** The agent drives the session's page through its window, opened when needed and only once it finished loading the session's URL. */
  const control = (/** @type {string} */ id) => {
    const url = urls.get(id);
    if (!url) return null;
    const browser = windows.ensure(id, url);
    browser.ensureControl();
    return readyWindow(browser);
  };
  function forget(/** @type {string} */ id) {
    urls.delete(id);
    for (const [origin, owner] of idByOrigin) if (owner === id) idByOrigin.delete(origin);
  }
  return {
    control, closeWindows,
    /** The page as it is, without opening a window for it. */
    peek: (/** @type {string} */ id) => readyWindow(windows.get(id)),
    inspect(/** @type {string} */ id, /** @type {boolean} */ on) { if (on) control(id); windows.get(id)?.inspect(on); },
    owns: (/** @type {any} */ contents) => pages.has(contents),
    /** Shows the session served at `url`; false when no session is. */
    show(/** @type {string} */ url) {
      const id = idByOrigin.get(new URL(url).origin);
      if (id) windows.show(id, url);
      return Boolean(id);
    },
    note(/** @type {{ id: string, state: string, platform?: string, serverUrl?: string }} */ session) {
      const live = isRunning(session);
      if (!live) windows.close(session.id);
      if (!live || session.platform !== 'web' || typeof session.serverUrl !== 'string') { forget(session.id); return; }
      try { idByOrigin.set(new URL(session.serverUrl).origin, session.id); urls.set(session.id, session.serverUrl); } catch { /* an address that is not a URL is not opened */ }
    },
    clear() { idByOrigin.clear(); urls.clear(); closeWindows(); },
  };
}
