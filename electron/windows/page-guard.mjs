// @ts-check
const PERMISSIONS = ['media', 'display-capture', 'clipboard-sanitized-write'];
const isLoopback = (/** @type {string} */ url) => /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\//.test(url);

/**
 * What each page may open, visit and ask for: the Runner's own page, a session's window and the hidden page that checks whether an app opened.
 * @param {{ appBase: string, mainContents: () => any, probeSession: () => any, isSessionPage: (contents: any) => boolean, showSession: (url: string) => boolean, mayOpen: (url: string) => boolean, openExternal: (url: string) => unknown }} deps
 */
export function createPageGuard({ appBase, mainContents, probeSession, isSessionPage, showSession, mayOpen, openExternal }) {
  const isApp = (/** @type {any} */ url) => typeof url === 'string' && url.startsWith(appBase);
  const allowed = (/** @type {any} */ contents, /** @type {string} */ permission, /** @type {any} */ details) =>
    contents === mainContents() && details.isMainFrame && isApp(details.requestingUrl) && PERMISSIONS.includes(permission);
  function permissions(/** @type {any} */ target) {
    target.setPermissionRequestHandler((/** @type {any} */ contents, /** @type {string} */ permission, /** @type {(yes: boolean) => void} */ callback, /** @type {any} */ details) => callback(allowed(contents, permission, details)));
    target.setPermissionCheckHandler((/** @type {any} */ contents, /** @type {string} */ permission, /** @type {string} */ _origin, /** @type {any} */ details) => allowed(contents, permission, details));
  }
  return {
    isApp, permissions,
    /** Privileged calls come only from the app's own top frame; any other page (probe windows, navigations) gets nothing. */
    fromApp: (/** @type {any} */ event) => event.sender === mainContents() && event.senderFrame === event.sender.mainFrame && isApp(event.senderFrame?.url),
    watch(/** @type {any} */ contents) {
      permissions(contents.session);
      const probe = contents.session === probeSession();
      contents.setWindowOpenHandler((/** @type {{ url: string }} */ { url }) => {
        const main = contents === mainContents();
        if (main && isLoopback(url)) { if (!showSession(url)) void openExternal(url); }
        else if (main ? mayOpen(url) : isSessionPage(contents) && /^https:\/\//.test(url)) void openExternal(url);
        return { action: 'deny' };
      });
      const mayVisit = (/** @type {string} */ url) => isSessionPage(contents) ? /^https?:\/\//.test(url) : probe ? isLoopback(url) : contents === mainContents() && isApp(url);
      contents.on('will-navigate', (/** @type {any} */ event, /** @type {string} */ url) => { if (!mayVisit(url)) event.preventDefault(); });
    },
  };
}
