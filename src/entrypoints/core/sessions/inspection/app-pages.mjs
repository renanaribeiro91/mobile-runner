import { navigatePage, readPage } from '../../../../contexts/devices/application/session/flow/page-navigation.mjs';
import { computerAddress, deviceAddress } from '../../../../contexts/device-route/domain/shown-address.mjs';

/** Where the app is and how it moves between pages. */
export function createAppPages(core) {
  /** The command line of the page the app shows: the session's browser window, or the WebView the recorder already holds; none for a native screen. */
  function pageCommand(sessionId) {
    if (core.sessions.coordinator.get(sessionId)?.platform === 'web') return (/** @type {string} */ method, /** @type {object} */ params) => core.window.webBridge.command(sessionId, method, params, false, method === 'Page.getNavigationHistory');
    const page = core.sessions.coordinator.pageOf(sessionId);
    return page ? (/** @type {string} */ method, /** @type {object} */ params) => page.command(method, params) : null;
  }
  /** Where the app is, for the address bar, and the size a browser page is shown at (null: the window's own, or no window open). */
  async function pageState(sessionId) {
    core.control.assertControllable(sessionId);
    const live = core.sessions.coordinator.get(sessionId);
    const [page, size] = await Promise.all([
      readPage({ run: pageCommand(sessionId), platform: live?.platform, url: core.sessions.coordinator.pageUrl(sessionId), serverUrl: live?.serverUrl }),
      live?.platform === 'web' ? core.window.webBridge.command(sessionId, 'Runner.pageSize', undefined, false, true).catch(() => null) : null,
    ]);
    // The device may reach this computer by another name: the person sees the project's own address, the one that also opens in their browser.
    return { ...page, url: computerAddress(page.url, live?.serverUrl), size };
  }
  /** Back, forward, reload or a typed address. */
  async function navigateSession({ sessionId, action, url }, by) {
    const control = core.control.actingOf(sessionId, by, false);
    const live = core.sessions.coordinator.get(sessionId);
    return navigatePage({ run: pageCommand(sessionId), platform: live?.platform, control, action, url: deviceAddress(url, live?.serverUrl, core.sessions.coordinator.pageUrl(sessionId)) });
  }

  return { pageState, navigateSession };
}
