// @ts-check
// Unified screen tree: the shape every adapter returns, the stable refs the agent acts on, the limits that keep it small and the
// short texts that describe an action. Pure: no IO, no clock.

import { plainText } from '../../../../shared/text/plain-text.mjs';
import { TICKING } from './screen-facts.constants.mjs';

export const LIMITS = { name: 80, value: 200, similar: 20, chars: 24000, maxNodes: 300, maxNodesCeiling: 1000, pastRefs: 500 };
const CONTENT_BAND = [0.06, 0.92];
const SYSTEM_EDGE = 0.06;
const DIRECTIONS = { up: 'cima', down: 'baixo', left: 'esquerda', right: 'direita' };
const KEYS = { home: 'Início', back: 'Voltar', apps: 'Apps recentes', enter: 'Enter', delete: 'Apagar', tab: 'Tab', forward: 'Avançar', reload: 'Recarregar', escape: 'Esc' };
const WORDS = new Set(['text', 'heading', 'img', 'generic']);
const FLAGS = ['disabled', 'focused', 'checked', 'selected', 'secure', 'system', 'scrollable'];

const steady = (/** @type {string | undefined} */ text) => text && !TICKING.test(text) ? text : '';
/** @param {string} text @param {number} max */
const clip = (text, max) => text.length > max ? `${text.slice(0, max - 1)}…` : text;
export const center = (/** @type {any} */ rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
/** Where a touch on an element goes: its center, in whole pixels. */
export const centerOf = (/** @type {any} */ entry) => { const { x, y } = center(entry.rect); return { x: Math.round(x), y: Math.round(y) }; };

/**
 * One adapter node, cleaned: strings clipped, values of secure fields dropped, rect rounded.
 * @param {any} raw
 */
function cleanNode({ key, id, cls, ...raw }) {
  const rect = raw.rect ?? { x: 0, y: 0, w: 0, h: 0 };
  const secure = raw.state?.secure === true;
  return { ...raw, rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) },
    name: typeof raw.name === 'string' && raw.name ? clip(raw.name, LIMITS.name) : undefined,
    value: !secure && raw.value != null && raw.value !== '' ? clip(String(raw.value), LIMITS.value) : undefined,
    children: (raw.children ?? []).map(cleanNode) };
}

/** @param {any} node @param {string} parent @param {number} index */
function fingerprintOf(node, parent, index) {
  if (node.key !== undefined) return `${node.source}|key:${node.key}`;
  return `${parent}/${node.source}|${node.id ?? ''}|${node.cls ?? node.role}|${node.name ?? ''}#${index}`;
}

/** Refs only grow: a ref that died is never handed out again, and its identity is kept (`past`) so the element can be found again. */
export function createRefTable() {
  return { next: 1, obs: 0, entries: /** @type {Map<string, any>} */ (new Map()), past: /** @type {Map<string, any>} */ (new Map()) };
}

/**
 * Gives every node of a new observation its ref: the one of the node it matches in the previous observation
 * (same fingerprint, the closest rectangle on a tie), or a fresh one. Refs that matched nothing die.
 * Only a reading the agent receives is counted (`count`); one the Runner makes to find an element by name keeps the refs true without moving `obs`.
 * @param {ReturnType<typeof createRefTable>} table @param {any[]} roots
 */
export function assignRefs(table, roots, { count = true } = {}) {
  const previous = new Map();
  for (const entry of table.entries.values()) previous.set(entry.fp, [...(previous.get(entry.fp) ?? []), entry]);
  const claimed = new Set();
  const entries = new Map();
  const visitAll = (/** @type {any[]} */ nodes, /** @type {string} */ parent) => {
    const seen = new Map();
    return nodes.map(node => {
      const base = fingerprintOf(node, parent, 0);
      const index = seen.get(base) ?? 0; seen.set(base, index + 1);
      return visit(node, parent, index);
    });
  };
  const visit = (/** @type {any} */ node, /** @type {string} */ parent, /** @type {number} */ index) => {
    const fp = fingerprintOf(node, parent, index);
    const free = (previous.get(fp) ?? []).filter((/** @type {any} */ entry) => !claimed.has(entry.ref));
    const here = center(node.rect);
    const distance = (/** @type {any} */ entry) => Math.hypot(center(entry.rect).x - here.x, center(entry.rect).y - here.y);
    const ref = free.sort((a, b) => distance(a) - distance(b))[0]?.ref ?? `e${table.next++}`;
    claimed.add(ref);
    entries.set(ref, { ref, fp, key: node.key, id: node.id, source: node.source, role: node.role, cls: node.cls, name: node.name, rect: node.rect, state: node.state, size: typeof node.value === 'string' ? node.value.length : 0 });
    return { ref, ...node, children: visitAll(node.children ?? [], fp) };
  };
  const tree = visitAll(roots, '');
  for (const [ref, entry] of table.entries) if (!entries.has(ref)) table.past.set(ref, entry);
  for (const ref of table.past.keys()) { if (table.past.size <= LIMITS.pastRefs) break; table.past.delete(ref); }
  table.entries = entries;
  if (count) table.obs++;
  return tree;
}

/** @param {ReturnType<typeof createRefTable>} table @param {string} ref */
export const resolveRef = (table, ref) => table.entries.get(ref);

/** Every node, depth first. @param {any[]} nodes @returns {any[]} */
export const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);

const bare = (/** @type {any} */ node) => !node.name && node.value === undefined && !node.actions?.length && !node.opaque && !node.note;

/** The words of a button, listed again as a text inside it. */
const echoes = (/** @type {any} */ child, /** @type {any} */ parent) => child.role === 'text' && child.name === parent.name && child.value === undefined && !child.actions?.length && !child.children.length;

/** Passage nodes lift their children; a wrapper around a single identical child disappears, and so does the text that only repeats the name of what holds it. */
function collapse(/** @type {any[]} */ nodes) {
  return nodes.flatMap(node => {
    const children = collapse(node.children ?? []);
    if (bare(node)) return children;
    if (children.length === 1 && !node.actions?.length && children[0].name === node.name && node.value === undefined) return children;
    return [{ ...node, children: children.filter(child => !echoes(child, node)) }];
  });
}

/** More than `LIMITS.similar` siblings of one role keep the first ones and say how many went away. */
function limitSimilar(/** @type {any[]} */ nodes, /** @type {{ omitted: number }} */ tally) {
  const counts = new Map();
  let dropped = 0;
  const kept = nodes.filter(node => {
    const count = (counts.get(node.role) ?? 0) + 1; counts.set(node.role, count);
    if (count <= LIMITS.similar) return true;
    dropped += 1 + flatten(node.children ?? []).length;
    return false;
  }).map(node => ({ ...node, children: limitSimilar(node.children ?? [], tally) }));
  tally.omitted += dropped;
  return dropped ? [...kept, { note: `… +${dropped} itens parecidos (use scroll ou root)`, rect: { x: 0, y: 0, w: 0, h: 0 }, children: [] }] : kept;
}

/** Keeps the first `max` nodes level by level, so a cut never leaves a child without its parent. */
function capNodes(/** @type {any[]} */ roots, /** @type {number} */ max, /** @type {{ omitted: number }} */ tally) {
  let budget = max;
  const keep = new Set();
  for (let level = roots; level.length && budget > 0;) {
    const next = [];
    for (const node of level) { if (budget <= 0) break; keep.add(node); budget--; next.push(...(node.children ?? [])); }
    level = next;
  }
  const rebuild = (/** @type {any[]} */ nodes) => nodes.filter(node => keep.has(node)).map(node => ({ ...node, children: rebuild(node.children ?? []) }));
  const kept = rebuild(roots);
  tally.omitted += flatten(roots).length - flatten(kept).length;
  return kept;
}

/**
 * Observation tree to what the agent reads: clipped, collapsed, limited. `omitted` counts every node left out.
 * @param {any[]} raw @param {{ maxNodes?: number, similar?: boolean }} [options] `similar: false` keeps every sibling that looks alike, up to `maxNodes`.
 */
export function pruneTree(raw, { maxNodes = LIMITS.maxNodes, similar = true } = {}) {
  const tally = { omitted: 0 };
  const whole = collapse(raw.map(cleanNode));
  const limited = similar ? limitSimilar(whole, tally) : whole;
  return { nodes: capNodes(limited, Math.min(Math.max(maxNodes, 1), LIMITS.maxNodesCeiling), tally), omitted: tally.omitted };
}

/** Nodes whose name or value contains the text (any case, with or without accents) and, when asked, with that role. @param {any[]} nodes @param {{ text?: string, role?: string }} query */
export function filterNodes(nodes, { text, role }) {
  const needle = plainText(text);
  return flatten(nodes).filter(node => !node.note && (!role || node.role === role) &&
    (!needle || plainText(node.name).includes(needle) || plainText(node.value).includes(needle))).map(node => ({ ...node, children: [] }));
}

/** @param {any[]} nodes @param {string} ref */
export function findSubtree(nodes, ref) {
  for (const node of nodes) {
    if (node.ref === ref) return node;
    const inside = findSubtree(node.children ?? [], ref);
    if (inside) return inside;
  }
  return undefined;
}

const line = (/** @type {any} */ node, /** @type {number} */ depth) => {
  const indent = '  '.repeat(depth);
  if (node.note) return `${indent}${node.note}`;
  const flags = FLAGS.filter(flag => node.state?.[flag] === true);
  const { x, y, w, h } = node.rect;
  // A text or a picture is told by its words: where it is only matters for what can be acted on or holds other things.
  const place = node.actions?.length || !node.name || node.source === 'ocr' || !WORDS.has(node.role) ? ` ${x},${y} ${w}x${h} ${node.source}` : '';
  return `${indent}[${node.ref}] ${node.role}${node.name ? ` "${node.name}"` : ''}${node.value !== undefined ? ` = "${node.value}"` : ''}${place}${flags.length ? ` {${flags.join(' ')}}` : ''}${node.opaque ? ` opaque:${node.opaque}` : ''}`;
};

/**
 * One line per node, indented by level. The hard limit of `LIMITS.chars` cuts whole lines and says so.
 * @param {any[]} nodes @param {string} header
 */
export function compactText(nodes, header) {
  const lines = [];
  let chars = header.length;
  let cut = 0;
  const walk = (/** @type {any[]} */ level, /** @type {number} */ depth) => {
    for (const node of level) {
      const text = line(node, depth);
      if (chars + text.length + 1 > LIMITS.chars) { cut++; } else { chars += text.length + 1; lines.push(text); }
      walk(node.children ?? [], depth + 1);
    }
  };
  walk(nodes, 0);
  return [header, ...lines, ...(cut ? [`… ${cut} linhas cortadas pelo limite de texto (use root ou query)`] : [])].join('\n');
}

/**
 * @param {{ obs: number, platform: string, screen?: { w: number, h: number }, count: number, omitted: number, missing?: { part: string, reason: string }[], rootGone?: boolean }} facts
 */
export const observationHeader = ({ obs, platform, screen, count, omitted, missing = [], rootGone = false }) =>
  [`obs ${obs}`, platform, ...(screen ? [`${screen.w}x${screen.h}`] : []), `${count} nós`, ...(omitted ? [`omitidos ${omitted}`] : []), ...(rootGone ? ['o root pedido não está na tela: a tela inteira'] : []),
    ...(missing.length ? [`sem: ${missing.map(item => `${item.part} (${item.reason})`).join(', ')}`] : [])].join(' · ');

/** What the middle of the screen shows, but for clocks and percentages: same text, same place twice in a row means the content ended. @param {any[]} nodes @param {{ h: number }} [screen] */
export function contentSignature(nodes, screen) {
  const [top, bottom] = CONTENT_BAND;
  return flatten(nodes).filter(node => !node.note && (!screen?.h || (center(node.rect).y >= screen.h * top && center(node.rect).y <= screen.h * bottom)))
    .map(node => `${node.role}|${steady(node.name)}|${steady(node.value)}|${node.rect.x},${node.rect.y},${node.rect.w},${node.rect.h}`).join('\n');
}

/** Address without credentials, query or fragment. @param {string} raw */
export function safeUrl(raw) {
  try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) ? { url: `${url.origin}${url.pathname}`, path: url.pathname } : null; } catch { return null; }
}

/**
 * The line the timeline shows for an action. Typed text, field values and addresses' parameters never go into it.
 * @param {string} op @param {{ role?: string, name?: string, reencontrado?: string, state?: { dialog?: boolean } }} [target] @param {{ direction?: string, key?: string, url?: string, to?: string, at?: boolean }} [extra]
 */
export function activityText(op, target = {}, extra = {}) {
  return `${actionText(op, target, extra)}${target.reencontrado ? ' (reencontrado na tela atual)' : ''}`;
}

/** @param {string} op @param {any} target @param {any} extra */
function actionText(op, target, extra) {
  const label = target.name ? `"${target.name}"` : target.role ? `o elemento ${target.role}` : extra.at ? 'a tela' : 'o elemento';
  const field = target.name ? `campo ${target.name}` : 'campo';
  const way = extra.direction ? DIRECTIONS[/** @type {keyof typeof DIRECTIONS} */ (extra.direction)] ?? extra.direction : '';
  switch (op) {
    case 'tap': return `Tocou em ${label}${target.state?.dialog && target.role === 'button' ? ' no alerta do sistema' : ''}`;
    case 'long_press': return `Segurou ${label}`;
    case 'type': return `Digitou no ${field}`;
    case 'clear': return `Limpou o ${field}`;
    case 'scroll': return `Rolou para ${way}`;
    case 'swipe': return `Deslizou para ${way}`;
    case 'drag': return `Arrastou ${label}`;
    case 'press': return `Apertou ${KEYS[/** @type {keyof typeof KEYS} */ (extra.key ?? '')] ?? extra.key ?? 'tecla'}`;
    case 'navigate': { const page = extra.url ? safeUrl(extra.url) : null; return page ? `Abriu ${page.path}` : 'Abriu um endereço'; }
    default: return op;
  }
}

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

/** The movement moved, then cut, to fit between the two edges of a screen `length` long. @param {number} from @param {number} to @param {number} length */
function offEdges(from, to, length) {
  const low = length * SYSTEM_EDGE, high = length - low;
  const shift = Math.max(low - Math.min(from, to), 0) || Math.min(high - Math.max(from, to), 0);
  const fit = (/** @type {number} */ value) => Math.min(Math.max(value + shift, low), high);
  return [fit(from), fit(to)];
}

/**
 * The two ends of a finger movement that moves a container (or the screen) the way `finger` goes, `amount` being the share of its length.
 * `size`, `middle` and `screen` are in the same unit as the result. The movement stays off the edges of the screen, where the system reads its own gestures (Home, back, notifications).
 * @param {{ size: { w: number, h: number }, middle: { x: number, y: number }, finger: string, amount?: number, screen: { w: number, h: number } }} geometry
 */
export function glidePoints({ size, middle, finger, amount = 0.5, screen }) {
  const sideways = finger === 'left' || finger === 'right';
  const length = Math.round(amount * (sideways ? size.w : size.h));
  const sign = finger === 'down' || finger === 'right' ? 1 : -1;
  const [dx, dy] = sideways ? [sign * length / 2, 0] : [0, sign * length / 2];
  const [x, x2] = sideways ? offEdges(middle.x - dx, middle.x + dx, screen.w) : [middle.x, middle.x];
  const [y, y2] = sideways ? [middle.y, middle.y] : offEdges(middle.y - dy, middle.y + dy, screen.h);
  return { x: Math.round(x), y: Math.round(y), x2: Math.round(x2), y2: Math.round(y2) };
}
