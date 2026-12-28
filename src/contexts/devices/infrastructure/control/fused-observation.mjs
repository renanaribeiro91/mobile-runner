// @ts-check
import { composeObservation, webViewOrigin } from '../../domain/screen/tree/webview/webview.mjs';

const holdsPage = (/** @type {any} */ node) => node.role === 'webview' || (node.children ?? []).some(holdsPage);
/** Whether the app draws something of its own around the page (a bar with a title, a tab): it may change with the page's address. */
const hasOwnBars = (/** @type {any[]} */ nodes) => nodes.some(node => node.role !== 'webview' && (Boolean(node.name) && !holdsPage(node) || hasOwnBars(node.children ?? [])));

const reasonOf = (/** @type {any} */ error) => error?.details?.reason ?? error?.code ?? 'falhou';

/**
 * The reading of a device whose app shows a page (AD-44): the page is read every time (it is the cheap, faithful part); the native screen around it, the slow part,
 * is read again only when something says it changed: no earlier reading, another address in an app that draws its own bars around the page or whose page changed height, another orientation, the page not having the focus (a system alert or
 * dialog is over it), the page being behind another screen of the app, a text field focused that may have moved the screen (`heldStill`), the page unreadable, or the native screen asked for. Otherwise the native frame and the page's place
 * measured on the last full reading are reused. A frame read under a keyboard or a dialog is never kept.
 * @param {{ readNative: (options: any) => Promise<any>, web?: any, calibrate?: boolean, scoped?: boolean, unavailable: (reason: string) => Error, extra?: (nativeSeen: any) => Promise<any>, covered?: () => Promise<boolean> }} deps
 *   `scoped` says the native reading brings more when what is out of view is asked for too: otherwise the same frame serves both. `extra` adds what the native tree does not list (the Android keyboard window) after a full reading and while a field is focused; `covered` says a system alert or dialog is over the app, which a cached frame cannot show.
 */
export function createFusedObserver({ readNative, web, calibrate = false, scoped = false, unavailable, extra, covered }) {
  /** @type {{ nativeSeen: any, origin: { x: number, y: number }, url: string, orientation: string, height: number, scope: string, bars: boolean, withKeyboard?: number } | undefined} */
  let frame;

  return async function observe(/** @type {any} */ options = {}) {
    const wants = (/** @type {string} */ part) => !options.source || options.source.includes(part);
    const missing = /** @type {{ part: string, reason: string }[]} */ ([]);
    /** @type {{ part: string, reason: string } | undefined} */
    let webMiss;
    const readWeb = () => web && wants('web') ? web.observe(options).catch((/** @type {any} */ error) => { webMiss = { part: 'web.tree', reason: reasonOf(error) }; return undefined; }) : Promise.resolve(undefined);
    /** @type {any} */
    let locked;
    const full = () => readNative(options).catch(error => { if (error?.code === 'DEVICE_LOCKED') locked = error; missing.push({ part: 'native.tree', reason: reasonOf(error) }); return undefined; });
    const readsNative = wants('native') || !web;
    // With no frame yet both are read at once; with one, the page decides whether the native screen is read again.
    const [first, early, over] = await Promise.all([readWeb(), readsNative && !frame ? full() : undefined, readsNative && web && covered ? covered().catch(() => false) : false]);
    const hidden = first?.visible === false;
    const inFront = first && !hidden && first.focus !== false && !over;
    const calm = inFront && first.editing !== true;
    const keyboard = inFront && !calm && frame && extra ? await extra(frame.nativeSeen) : undefined;
    // The keyboard either shrinks the page, which stays where it was, or pushes the whole screen up at the same height: only then does the frame lie.
    const heldStill = inFront && !calm && frame && extra && (!keyboard || first.screen?.h < frame.height);
    // The keyboard is still closing when the next page is read: a height seen under it is not another screen.
    if (heldStill && keyboard && frame) frame.withKeyboard = first.screen?.h;
    const fresh = early ?? (readsNative && (!frame || !(calm || heldStill) || options.source?.includes('native') || first.url !== frame.url && (frame.bars || ![frame.height, frame.withKeyboard].includes(first.screen?.h)) || first.screen?.orientation !== frame.orientation || scoped && options.scope !== frame.scope) ? await full() : undefined);
    // A page behind a native screen still answers with what it had: when the native reading shows no page either, what it says is not on the screen.
    const webSeen = hidden && fresh && !fresh.nodes.some(holdsPage) ? undefined : first;
    const nativeSeen = fresh ?? (readsNative ? frame?.nativeSeen : undefined);
    if (!nativeSeen && !webSeen && locked) throw locked;
    if (!nativeSeen && !webSeen) throw unavailable([...missing, ...(webMiss ? [webMiss] : [])].map(item => item.reason).join('; '));
    if (fresh) {
      const origin = calm ? webViewOrigin(fresh.nodes, webSeen.nodes, { calibrate }) : undefined;
      frame = origin ? { nativeSeen: fresh, origin, url: webSeen.url, orientation: webSeen.screen?.orientation, height: webSeen.screen?.h, scope: options.scope, bars: hasOwnBars(fresh.nodes) } : undefined;
    }
    const seen = composeObservation({ nativeSeen, webSeen, webMiss, missing, calibrate, origin: fresh ? undefined : frame?.origin });
    const added = fresh && extra ? await extra(fresh) : keyboard;
    return added ? { ...seen, nodes: [...seen.nodes, added] } : seen;
  };
}
