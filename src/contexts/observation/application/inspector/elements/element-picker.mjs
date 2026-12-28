// @ts-check
import { unavailable } from '../page/page-reading.mjs';
import { findElementAt } from './element-at.mjs';

/**
 * The injected agent of the iPhone (chobitsu) has no `DOM.getNodeForLocation` and no way to hand one node to the window (`DOM.querySelector` and `DOM.requestNode` do not push it), but its own inspect mode does:
 * it sends the node and the way to it on the pointer's move and names it on the click. The pointer is the Runner's, so the events are made here, at the point, for whichever of the mouse or the touch listeners the page has.
 * @param {import('../../../infrastructure/inspector/connection/hub.mjs').PageLink} link @param {{ x: number, y: number }} at
 */
async function selectByInspectMode(link, { x, y }) {
  await link.command('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: {} });
  try {
    const result = await link.command('Runtime.evaluate', { returnByValue: true, expression: `(function () { var root = document.documentElement, at = { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true }, hit = document.elementFromPoint(${x}, ${y});
      if (!hit) return false;
      ['mousemove', 'click'].forEach(function (type) { root.dispatchEvent(new MouseEvent(type, at)); });
      ['touchmove', 'touchend'].forEach(function (type) { var event = new Event(type, { bubbles: true, cancelable: true }), points = [{ clientX: ${x}, clientY: ${y} }]; event.touches = points; event.changedTouches = points; root.dispatchEvent(event); });
      return true; })()` });
    return { ok: result?.result?.value === true };
  } finally { await link.command('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} }).catch(() => {}); }
}

/** Picking an element on the mirrored screen.
 * @param {{ hub: ReturnType<typeof import('../../../infrastructure/inspector/connection/hub.mjs').createInspectorHub>, linkOf: (sessionId: string) => Promise<{ link: import('../../../infrastructure/inspector/connection/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }> }} deps */
export function createElementPicker({ hub, linkOf }) {
  /**
   * `hover` says which element is under the pointer and where it is on the picture, for the window to outline at once: nothing is drawn on the page, whose picture would bring the outline back late.
   * `select` hands the element to the Elements panel as if it had been picked there and `stop` ends the panel's picking. `x` and `y` are pixels of the picture, `width` and `height` its size.
   * @param {{ sessionId: string, action: 'hover' | 'select' | 'stop', x?: number, y?: number, width?: number, height?: number }} request
   */
  async function pick({ sessionId, action, x = 0, y = 0, width = 0, height = 0 }) {
    if (action === 'stop') { hub.push(sessionId, 'Overlay.inspectModeCanceled', {}); return { ok: true }; }
    const { link, via } = await linkOf(sessionId);
    const { at, ...found } = await findElementAt(link, { x, y, width, height });
    if (action === 'hover') return { ok: Boolean(found.box), ...found };
    const point = { x: Math.round(at.x), y: Math.round(at.y) };
    await Promise.all(['DOM.enable', 'Overlay.enable'].map(method => link.command(method).catch(() => {})));
    if (via === 'agent') return selectByInspectMode(link, point);
    let node;
    try { node = await link.command('DOM.getNodeForLocation', { ...point, includeUserAgentShadowDOM: false }); }
    catch { throw unavailable('Esta página não informa o elemento sob um ponto: use o seletor do próprio painel Elementos.'); }
    return { ok: Boolean(node?.backendNodeId) && hub.push(sessionId, 'Overlay.inspectNodeRequested', { backendNodeId: node.backendNodeId }) };
  }

  return { pick };
}
