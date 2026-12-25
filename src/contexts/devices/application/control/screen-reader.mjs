// @ts-check
import { contentSignature, flatten } from '../../domain/screen/device-tree.mjs';
import { nameFromInside } from '../../domain/screen/screen-facts.mjs';
import { FRESH_MS, SESSION_SOURCES, SETTLED_MS, SIGNATURE_SCOPE, SLOW_READING_MS } from '../session/device-control.constants.mjs';
import { unsupported } from './session-sources.mjs';

// The page of the app not being debuggable is a missing part of the tree, not a control that is down.
const NOT_A_FAILURE = new Set(['OPERATION_UNSUPPORTED', 'WEBVIEW_NOT_DEBUGGABLE']);

/** A change is told only when both readings around the action succeeded, finished loading and lacked the same parts: otherwise a lost reading would pass for a change. */
const partsLost = (/** @type {any} */ seen) => JSON.stringify(seen.missing.map((/** @type {any} */ gap) => gap.part).filter((/** @type {string} */ part) => part !== 'app'));
export const readingsAgree = (/** @type {any} */ before, /** @type {any} */ after) => Boolean(before && after && !before.loading && !after.loading && partsLost(before) === partsLost(after));

/** Reads what is on the screen from every source of the session. @param {{ sources: ReturnType<typeof import('./session-sources.mjs').createSessionSources>, native?: any, now: () => number }} deps */
export function createScreenReader({ sources: { present }, native, now }) {
  /** `screen` is the size of the last screen read and `changedAt` when something last acted on it. @type {{ screen?: { w: number, h: number }, changedAt: number }} */
  const reader = { changedAt: -Infinity };

  /** The sources this session has already given elements from: one of them missing now means the screen was not read whole. @type {Set<string>} */
  const readParts = new Set();
  /** Why this reading cannot prove that something left the screen; undefined when it can. */
  const unread = (/** @type {any} */ seen) => seen.missing.find((/** @type {any} */ gap) => gap.part === 'app' || readParts.has(gap.part))?.reason;

  async function gather(/** @type {any} */ options) {
    const wants = (/** @type {string} */ name) => !options.source || options.source.some((/** @type {string} */ wanted) => SESSION_SOURCES[/** @type {keyof typeof SESSION_SOURCES} */ (wanted)] === name);
    // A device adapter that reads the page itself hands back one fused tree: the page is not observed a second time.
    const fused = native?.observesWeb === true;
    const sources = present().filter(([name]) => fused ? name === 'native' && (wants('native') || wants('web')) : wants(name));
    const results = await Promise.all(sources.map(async ([name, adapter]) => {
      if (typeof adapter.observe !== 'function') return { name, missing: { part: `${name}.tree`, reason: adapter.unsupported?.observe ?? 'não implementado' } };
      try { return { name, ...(await adapter.observe(options)) }; }
      catch (error) { return { name, error, missing: { part: `${name}.tree`, reason: /** @type {any} */ (error)?.details?.reason ?? /** @type {any} */ (error)?.code ?? 'falhou' } }; }
    }));
    const seen = results.filter(result => !result.missing);
    // A control that is down or starting says so with its own code: only a source that does not exist is "unsupported".
    const down = results.find(result => result.error?.code && !NOT_A_FAILURE.has(result.error.code))?.error;
    if (!seen.length && down) throw down;
    if (!seen.length) throw unsupported(results.map(result => result.missing?.reason).filter(Boolean).join('; ') || 'Esta sessão não tem fonte de árvore.');
    const screen = seen.find(result => result.screen)?.screen;
    if (screen) reader.screen = screen;
    const nodes = nameFromInside(seen.flatMap(result => result.nodes ?? []));
    for (const node of flatten(nodes)) if (node.source) readParts.add(`${node.source}.tree`);
    return { nodes, screen, loading: seen.some(result => result.loading),
      missing: [...results.flatMap(result => result.missing ? [result.missing] : []), ...seen.flatMap(result => result.partial ?? [])] };
  }

  /** The last whole reading of what is in view, and when something last acted on the screen: a slow reading just made is not made again. @type {any} */
  let recent;
  async function read(/** @type {any} */ options) {
    const began = now(), seen = await gather(options), whole = !options.source && options.scope === 'viewport';
    if (whole) recent = { ...seen, signature: contentSignature(seen.nodes, seen.screen), began, at: now() };
    return whole ? recent : seen;
  }
  const slowAndFresh = () => recent && recent.at - recent.began >= SLOW_READING_MS && now() - recent.at <= FRESH_MS && !recent.loading && !recent.missing.length ? recent : undefined;
  /** The screen as it was before an action: the reading the agent has just seen, when nothing acted since and the screen was already in place. */
  const already = () => { const seen = slowAndFresh(); return seen && seen.began - reader.changedAt >= SETTLED_MS ? seen : undefined; };

  const glance = () => read({ ...SIGNATURE_SCOPE });

  return Object.assign(reader, { read, glance, unread, slowAndFresh, already });
}
