// @ts-check
/** What the page itself can tell about how it is doing, in every mode (the agent has no performance protocol): timings, DOM size, heap when the engine exposes it, and a half-second frame count. */
export const pagePerformanceExpression = `(async function () {
  var navigation = performance.getEntriesByType('navigation')[0], paint = performance.getEntriesByType('paint').filter(function (entry) { return entry.name === 'first-contentful-paint'; })[0], memory = performance.memory;
  var raw = { heapUsed: memory && memory.usedJSHeapSize, heapTotal: memory && memory.totalJSHeapSize, nodes: document.getElementsByTagName('*').length, documents: 1 + document.getElementsByTagName('iframe').length,
    loadMs: navigation && navigation.loadEventEnd, firstPaintMs: paint && paint.startTime, resources: performance.getEntriesByType('resource').length };
  // A page that is not drawing (hidden, suspended) never fires a frame: no number then, never a made-up one.
  raw.fps = await new Promise(function (resolve) {
    var frames = 0, first, timer = setTimeout(function () { resolve(undefined); }, 900);
    function tick(now) {
      if (first === undefined) first = now; else frames++;
      if (now - first >= 500) { clearTimeout(timer); resolve(frames * 1000 / (now - first)); } else requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
  return raw;
})()`;

const finite = (/** @type {unknown} */ value) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const seconds = (/** @type {unknown} */ milliseconds) => { const value = finite(milliseconds); return value === undefined ? undefined : Math.round(value) / 1000; };

/** The panel's fields from the page's own reading; what the engine does not expose stays undefined, which the panel shows as a dash. @param {any} raw */
export function metricsFromPage(raw) {
  return { heapUsedBytes: finite(raw?.heapUsed), heapTotalBytes: finite(raw?.heapTotal), domNodes: finite(raw?.nodes), documents: finite(raw?.documents),
    loadSeconds: seconds(raw?.loadMs) || undefined, firstPaintSeconds: seconds(raw?.firstPaintMs), resources: finite(raw?.resources), fps: finite(raw?.fps) === undefined ? undefined : Math.round(raw.fps) };
}
