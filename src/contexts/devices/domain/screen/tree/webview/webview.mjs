// @ts-check
// The page of a WebView placed inside the native tree. Pure: no IO, no clock.
import { flatten } from '../nodes/nodes.mjs';

const area = (/** @type {any} */ rect) => rect.w * rect.h;
const moved = (/** @type {any[]} */ nodes, /** @type {{ x: number, y: number }} */ origin) => nodes.map(node => ({ ...node, rect: { ...node.rect, x: node.rect.x + origin.x, y: node.rect.y + origin.y }, children: moved(node.children ?? [], origin) }));

const median = (/** @type {number[]} */ values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Where the page's top-left corner is on the screen: the median shift between the web and native nodes that carry the same, unique name; the WebView's corner when no name matches. */
function calibratedOrigin(/** @type {any} */ view, /** @type {any[]} */ web) {
  const byName = (/** @type {any[]} */ nodes) => { const names = new Map(); for (const node of flatten(nodes)) if (node.name) names.set(node.name, [...(names.get(node.name) ?? []), node]); return names; };
  const inside = byName(view.children ?? []), page = byName(web);
  const shifts = [...page].filter(([name, nodes]) => nodes.length === 1 && inside.get(name)?.length === 1).map(([name, [one]]) => ({ x: inside.get(name)[0].rect.x - one.rect.x, y: inside.get(name)[0].rect.y - one.rect.y }));
  return shifts.length ? { x: median(shifts.map(shift => shift.x)), y: median(shifts.map(shift => shift.y)) } : view.rect;
}

const webViewOf = (/** @type {any[]} */ native) => flatten(native).filter(node => node.role === 'webview').sort((a, b) => area(b.rect) - area(a.rect))[0];

/** Where the page's top-left corner sits on the screen, as `fuseWebView` places it; undefined without a WebView or a page. @param {any[] | undefined} native @param {any[] | undefined} web */
export function webViewOrigin(native, web, { calibrate = false } = {}) {
  const view = native && web?.length ? webViewOf(native) : undefined;
  return view ? (calibrate ? calibratedOrigin(view, web ?? []) : { x: view.rect.x, y: view.rect.y }) : undefined;
}

/**
 * Puts the page's tree inside the WebView node that shows it, so one tree has the native screen with the page in place.
 * A web rect is in capture pixels from the page's top-left corner (CSS pixels times the device pixel ratio, already net of scroll),
 * so on the screen it is the WebView's origin plus that rect. The nodes the WebView held natively leave: the page is the better reading.
 * Without a native tree the page is returned where it is, and `approx` says its positions are not placed on the screen.
 * With `calibrate` (iOS: a WKWebView sits under the bars with an inset, so its page starts lower than the node does) the origin is not the node's corner but the shift
 * the screen itself shows: the native tree lists the page's own text with its true place, so the median distance between the names both trees have once is the origin.
 * `origin`, when given, is where the page sits (measured on an earlier full reading) and replaces the measurement.
 * @param {any[] | undefined} native @param {any[] | undefined} web @param {{ calibrate?: boolean, origin?: { x: number, y: number } }} [options]
 * @returns {{ nodes: any[], placed: boolean, webview: boolean }}
 */
export function fuseWebView(native, web, { calibrate = false, origin } = {}) {
  if (!web?.length) return { nodes: native ?? [], placed: true, webview: false };
  if (!native) return { nodes: web, placed: false, webview: false };
  const view = webViewOf(native);
  if (!view) return { nodes: native, placed: true, webview: false };
  const placed = moved(web, origin ?? (calibrate ? calibratedOrigin(view, web) : view.rect));
  const swap = (/** @type {any[]} */ nodes) => nodes.map(node => node === view ? { ...node, children: placed } : { ...node, children: swap(node.children ?? []) });
  return { nodes: swap(native), placed: true, webview: true };
}

const hasWebView = (/** @type {any[]} */ nodes) => nodes.some(node => node.role === 'webview' || hasWebView(node.children ?? []));

/** A WebView whose page could not be read says so, instead of looking empty. @param {any[]} nodes @returns {any[]} */
const markOpaque = nodes => nodes.map(node => ({ ...node, ...(node.role === 'webview' ? { opaque: 'sem DOM: o app não deixa a WebView ser depurada' } : {}), children: markOpaque(node.children ?? []) }));

/**
 * What a device adapter answers when it reads the native screen and the page of its WebView together: the page inside the WebView node, and what could not be read
 * said in `partial`. `nativeSeen` and `webSeen` are `{ screen, nodes, loading? }` or undefined; `webMiss` is why the page could not be read.
 * @param {{ nativeSeen?: any, webSeen?: any, webMiss?: { part: string, reason: string }, missing?: { part: string, reason: string }[], calibrate?: boolean, origin?: { x: number, y: number } }} parts
 */
export function composeObservation({ nativeSeen, webSeen, webMiss, missing = [], calibrate = false, origin }) {
  const fused = fuseWebView(nativeSeen?.nodes, webSeen?.nodes, { calibrate, origin });
  let nodes = fused.nodes;
  const partial = [...missing, ...(nativeSeen?.partial ?? [])];
  if (webSeen && !nativeSeen) partial.push({ part: 'web.position', reason: 'sem a árvore nativa, as posições da página são aproximadas' });
  if (webMiss && (!nativeSeen || nodes.length && hasWebView(nodes))) { partial.push(webMiss); nodes = markOpaque(nodes); }
  return { screen: nativeSeen?.screen ?? webSeen?.screen, nodes, loading: Boolean(webSeen?.loading), partial };
}
