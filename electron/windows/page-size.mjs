// The size a session's page is shown at belongs to its window: it is kept here, so "Ajustar" follows the window being resized
// and the size comes back when the debugger, which carries the emulation, is attached again.

/** A window being dragged fires many resizes: the page is fitted once they pause. */
const SETTLE_MS = 80;
/** @typedef {{ width: number, height: number, deviceScaleFactor: number, mobile: boolean, touch: boolean, userAgent?: string, scale: number, fit?: boolean }} PageSize */
/** @type {WeakMap<any, PageSize>} */
const sizes = new WeakMap();
const followed = new WeakSet();

/** "Ajustar" shrinks the zoom, never grows it, until the whole page shows in the window. @param {any} window @param {PageSize} size */
function scaleOf(window, size) {
  if (!size.fit) return size.scale;
  const [width, height] = window.getContentSize();
  return Math.min(1, width / size.width, height / size.height);
}

/** @param {PageSize} size @param {number} scale */
function metricsOf({ width, height, deviceScaleFactor, mobile }, scale) {
  const turned = width > height;
  return { width, height, deviceScaleFactor, mobile, scale, ...(mobile ? { screenOrientation: { type: turned ? 'landscapePrimary' : 'portraitPrimary', angle: turned ? 90 : 0 } } : {}) };
}

/** @param {any} window */
function follow(window) {
  if (followed.has(window)) return;
  followed.add(window);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  window.on('resize', () => {
    if (!sizes.get(window)?.fit) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const size = sizes.get(window);
      if (!size?.fit || window.isDestroyed() || !window.webContents.debugger.isAttached()) return;
      window.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', metricsOf(size, scaleOf(window, size))).catch(() => {});
    }, SETTLE_MS);
  });
}

/** Shows the page at `size`, or at the window's own when there is none. One round trip each, in parallel: the page never reloads. @param {any} window @param {PageSize | undefined} size */
export async function showPageAt(window, size) {
  const send = (/** @type {string} */ method, /** @type {object} */ params) => window.webContents.debugger.sendCommand(method, params);
  const scale = size ? scaleOf(window, size) : 1;
  if (size) { sizes.set(window, size); follow(window); } else sizes.delete(window);
  await Promise.all([
    size ? send('Emulation.setDeviceMetricsOverride', metricsOf(size, scale)) : send('Emulation.clearDeviceMetricsOverride', {}),
    send('Emulation.setTouchEmulationEnabled', size?.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false }),
    send('Emulation.setUserAgentOverride', { userAgent: size?.userAgent ?? '' }),
  ]);
  return { scale };
}

/** The size the page is shown at now; null when it is the window's own. @param {any} window */
export const pageSizeOf = window => sizes.get(window) ?? null;

/** Puts the kept size back after the debugger was attached again. @param {any} window */
export async function restorePageSize(window) {
  const size = sizes.get(window);
  if (size) await showPageAt(window, size).catch(() => {});
}
