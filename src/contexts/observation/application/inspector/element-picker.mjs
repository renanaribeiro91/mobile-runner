// @ts-check
import { evaluate, unavailable } from './page-reading.mjs';

/** How the element under the pointer is outlined on the page while picking. */
const PICK_HIGHLIGHT = { contentColor: { r: 111, g: 168, b: 220, a: 0.66 }, paddingColor: { r: 147, g: 196, b: 125, a: 0.55 }, borderColor: { r: 255, g: 229, b: 153, a: 0.66 }, marginColor: { r: 246, g: 178, b: 107, a: 0.66 }, showInfo: true };

const PICK_GROUP = 'runner-pick';
/**
 * The injected agent of the iPhone (chobitsu) has no `DOM.getNodeForLocation` and its overlay takes an object, not a backend id: the page itself says which element is under the point
 * (`elementFromPoint`, in the points the screen already speaks) and the overlay outlines that object, released at once so moving the pointer keeps nothing in the page; picking runs the agent's own inspect mode at the point.
 * @param {import('../../infrastructure/inspector/connection/hub.mjs').PageLink} link
 * @param {'hover' | 'select'} action
 */
async function pickByObject(link, action, x, y) {
  if (action === 'select') {
    // chobitsu has no way to hand one node to the window (`DOM.querySelector` and `DOM.requestNode` do not push it), but its own inspect mode does: it sends the node and the way to it on the pointer's move and names it on the click.
    // The pointer is the Runner's, so the events are made here, at the point, for whichever of the mouse or the touch listeners the page has.
    await link.command('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: PICK_HIGHLIGHT });
    try {
      const result = await link.command('Runtime.evaluate', { returnByValue: true, expression: `(function () { var root = document.documentElement, at = { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true }, hit = document.elementFromPoint(${x}, ${y});
        if (!hit) return false;
        ['mousemove', 'click'].forEach(function (type) { root.dispatchEvent(new MouseEvent(type, at)); });
        ['touchmove', 'touchend'].forEach(function (type) { var event = new Event(type, { bubbles: true, cancelable: true }), points = [{ clientX: ${x}, clientY: ${y} }]; event.touches = points; event.changedTouches = points; root.dispatchEvent(event); });
        return true; })()` });
      return { ok: result?.result?.value === true };
    } finally { await link.command('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} }).catch(() => {}); }
  }
  const { result } = await link.command('Runtime.evaluate', { expression: `document.elementFromPoint(${x}, ${y})`, objectGroup: PICK_GROUP }).catch(() => ({ result: undefined }));
  if (!result?.objectId) return { ok: false };
  try { await link.command('Overlay.highlightNode', { objectId: result.objectId, highlightConfig: PICK_HIGHLIGHT }); return { ok: true }; }
  finally { void link.command('Runtime.releaseObjectGroup', { objectGroup: PICK_GROUP }).catch(() => {}); }
}

/** Picking an element on the mirrored screen.
 * @param {{ hub: ReturnType<typeof import('../../infrastructure/inspector/connection/hub.mjs').createInspectorHub>, linkOf: (sessionId: string) => Promise<{ link: import('../../infrastructure/inspector/connection/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }> }} deps */
export function createElementPicker({ hub, linkOf }) {
  /** The links being picked on, with the screen density each answered once: moving the pointer then costs two page commands, not four. @type {WeakMap<object, Promise<number>>} */
  const picking = new WeakMap();

  /**
   * Picking an element on the mirrored screen: `hover` outlines the element under the pointer on the page, `select` hands it to the Elements panel as if it had been picked
   * there, `stop` takes the outline off. `x` and `y` are the screen's own units (capture pixels; points on an iPhone); the page wants CSS pixels.
   * @param {{ sessionId: string, action: 'hover' | 'select' | 'stop', x?: number, y?: number }} request
   */
  async function pick({ sessionId, action, x = 0, y = 0 }) {
    const { link, via } = await linkOf(sessionId);
    if (action === 'stop') { picking.delete(link); hub.push(sessionId, 'Overlay.inspectModeCanceled', {}); await link.command('Overlay.hideHighlight').catch(() => {}); return { ok: true }; }
    // The page draws an outline only after DOM and Overlay are enabled; the density is read once per pick, not at every move of the pointer.
    let armed = picking.get(link);
    if (!armed) {
      armed = Promise.all([link.command('DOM.enable').catch(() => {}), link.command('Overlay.enable').catch(() => {}), via === 'agent' ? 1 : evaluate(link, 'devicePixelRatio').catch(() => 1)]).then(([, , density]) => Number(density) || 1);
      picking.set(link, armed);
    }
    const scale = await armed;
    if (via === 'agent') return pickByObject(link, action, Math.round(x / scale), Math.round(y / scale));
    let node;
    try { node = await link.command('DOM.getNodeForLocation', { x: Math.round(x / scale), y: Math.round(y / scale), includeUserAgentShadowDOM: false }); }
    catch { throw unavailable('Esta página não informa o elemento sob um ponto: use o seletor do próprio painel Elementos.'); }
    if (!node?.backendNodeId) return { ok: false };
    if (action === 'select') {
      await link.command('Overlay.hideHighlight').catch(() => {});
      return { ok: hub.push(sessionId, 'Overlay.inspectNodeRequested', { backendNodeId: node.backendNodeId }) };
    }
    await link.command('Overlay.highlightNode', { backendNodeId: node.backendNodeId, highlightConfig: PICK_HIGHLIGHT });
    return { ok: true };
  }

  return { pick };
}
