// @ts-check
import { randomUUID } from 'node:crypto';
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { createApprovals } from '../../../shared/domain/approvals.mjs';
import { PROBLEM_STATES, controlAction } from '../domain/device-states.mjs';
import { DEVICE_OPS, allOpKeys, opKey, validateParams } from '../domain/device-ops.mjs';
import { LIMITS, activityText, assignRefs, compactText, contentSignature, createRefTable, filterNodes, findSubtree, flatten, observationHeader, pruneTree, resolveRef, safeUrl } from '../domain/device-tree.mjs';
import { namedNodes, whereabouts } from '../domain/named-nodes.mjs';
import { FIRST_LOOK_MS, INERT_ROLES, KEYBOARD_SETTLE_MS, LOST_READINGS, MAX_SCROLLS, OFFERED, OPENING_LOOKS, OPENING_MS, SESSION_SOURCES, SIGNATURE_SCOPE, TEXT_OPS, TIMEOUT_NODES, TOUCHES } from './device-control.constants.mjs';

/** What an agent can ask of a device, by meaning. An adapter implements an op by having a method of the same name: that is all `capabilities` reads. */
export const OPS = ['observe', 'tap', 'long_press', 'type', 'clear', 'scroll', 'swipe', 'drag', 'press', 'navigate', 'screenshot'];
const CHANGING = new Set(OPS.filter(op => !['observe', 'screenshot'].includes(op)));
const centreOf = (/** @type {{ x: number, y: number, w: number, h: number }} */ rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
const within = (/** @type {{ x: number, y: number }} */ point, /** @type {{ x: number, y: number, w: number, h: number }} */ rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
const keyboardOf = (/** @type {any[]} */ nodes) => flatten(nodes).find(node => node.role === 'keyboard' && node.rect);

/** Opening the app again is closing it and opening it, on every platform: the tables have no op of their own for it, and a table that cannot close the app says why for it too. */
const operationOf = (/** @type {any} */ operations, /** @type {string} */ key) => key !== 'app.relaunch' ? operations?.[key]
  : typeof operations?.['app.terminate']?.run === 'function' && typeof operations?.['app.launch']?.run === 'function'
    ? { run: async (/** @type {any} */ params) => { await operations['app.terminate'].run(params); await operations['app.launch'].run(params); } }
    : operations?.['app.terminate'];

// The page of the app not being debuggable is a missing part of the tree, not a control that is down.
const NOT_A_FAILURE = new Set(['OPERATION_UNSUPPORTED', 'WEBVIEW_NOT_DEBUGGABLE']);
const unsupported = (/** @type {string} */ reason) => new RunnerError('OPERATION_UNSUPPORTED', { reason });

/**
 * The port an agent and the window share to see and drive one session's device: one queue so gestures never interleave, stable refs, what is supported
 * and why not, the person's approval of destructive ops and the activity line each change leaves in the session log.
 * An adapter is `{ [op](entry, args), observe(options) → { screen, nodes, loading? }, unsupported?, degraded?, state?(), url?() }`; `entry` is what the last observation recorded for `args.ref`.
 * `operations` changes the device's own state: `{ via, appId?, [kind.op]: { run(params), degraded? } | { unsupported } }`.
 * A destructive op waits for the person: `ask({ id, op, app })` tells the window, `grant(id)` is their yes (the code the agent repeats the op with) and `deny(id)` the no.
 * @param {{ native?: any, web?: any, operations?: any, log?: (event: any) => Promise<any>, ask?: (request: { id: string, op: string, app?: string }) => void, platform?: string, now?: () => number, sleep?: (ms: number) => Promise<void>, newToken?: () => string, refs?: ReturnType<typeof createRefTable> }} deps
 */
export function createDeviceControl({ native, web, operations, log, ask, platform = web && !native ? 'web' : 'device', now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), newToken = randomUUID, refs = createRefTable() }) {
  const adapters = { native, web };
  const table = refs;
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve();
  const approvals = createApprovals({ ask, now, newToken });
  /** @type {{ w: number, h: number } | undefined} */
  let lastScreen;

  const enqueue = (/** @type {() => Promise<any>} */ work) => {
    const run = queue.then(work, work);
    queue = run.catch(() => {});
    return run;
  };
  // What the person does on the screen keeps its own order but never waits behind the agent's work (a screen reading can take seconds).
  let personQueue = Promise.resolve();
  const enqueuePerson = (/** @type {() => Promise<any>} */ work) => {
    const run = personQueue.then(work, work);
    personQueue = run.catch(() => {});
    return run;
  };

  const present = () => /** @type {[string, any][]} */ (Object.entries(adapters).filter(([, adapter]) => adapter));

  function capabilities() {
    /** @type {Record<string, any>} */
    const ops = {};
    const state = present().map(([, adapter]) => adapter.state?.()).find(Boolean) ?? 'ready';
    const waiting = state === 'ready' ? undefined : present().map(([, adapter]) => adapter.reason?.()).find(Boolean) ?? 'O controle do aparelho ainda não está pronto.';
    for (const op of OPS) {
      if (waiting) { ops[op] = { via: null, notReady: true, reason: waiting }; continue; }
      const via = present().filter(([, adapter]) => typeof adapter[op] === 'function');
      if (!via.length) {
        const reason = present().map(([, adapter]) => adapter.unsupported?.[op]).find(Boolean) ?? 'Nenhuma das fontes desta sessão implementa esta operação.';
        ops[op] = { via: null, reason };
        continue;
      }
      const degraded = via.map(([, adapter]) => adapter.degraded?.[op]).find(Boolean);
      ops[op] = { via: via.map(([name]) => name).join('+'), ...(degraded ? { degraded: true, reason: degraded } : {}) };
    }
    /** @type {Record<string, any>} */
    const changes = {};
    for (const key of allOpKeys()) {
      const entry = operationOf(operations, key);
      changes[key] = typeof entry?.run === 'function' ? { via: operations.via, ...(entry.degraded ? { degraded: true, reason: entry.degraded } : {}) }
        : { via: null, reason: entry?.unsupported ?? 'Nenhuma das fontes desta sessão implementa esta operação.' };
    }
    const mode = present().map(([, adapter]) => adapter.mode?.()).find(Boolean);
    const fallback = present().map(([, adapter]) => adapter.fallback?.()).find(Boolean);
    const problem = PROBLEM_STATES.has(state);
    const code = state === 'failed' ? 'CONTROL_NOT_READY' : problem ? present().map(([, adapter]) => adapter.problem?.()).find(Boolean) : undefined;
    const reason = waiting;
    const action = controlAction(state);
    const modeCode = present().map(([, adapter]) => adapter.fallbackCode?.()).find(Boolean);
    const openOnNetwork = present().some(([, adapter]) => adapter.openOnNetwork?.() === true);
    const liveTouch = present().some(([, adapter]) => typeof adapter.touch === 'function' && adapter.liveTouch?.() !== false);
    return { platform, state, liveTouch, ...(code ? { code } : {}), ...(reason ? { reason } : {}), ...(action ? { action } : {}), ...(mode ? { mode } : {}), ...(fallback ? { modeReason: fallback } : {}), ...(modeCode ? { modeCode } : {}), ...(openOnNetwork ? { openOnNetwork } : {}), ops, operations: changes };
  }

  /** The adapter that handles an op: the one that owns the ref, else the page for navigation, else the device first. */
  function route(/** @type {string} */ op, /** @type {any} */ entry) {
    const named = entry ? SESSION_SOURCES[/** @type {keyof typeof SESSION_SOURCES} */ (entry.source)] : undefined;
    const order = named ? [named] : op === 'navigate' ? ['web', 'native'] : ['native', 'web'];
    const chosen = order.map(name => /** @type {any} */ (adapters)[name]).find(adapter => adapter && typeof adapter[op] === 'function');
    if (chosen) return chosen;
    const reason = order.map(name => /** @type {any} */ (adapters)[name]?.unsupported?.[op]).find(Boolean) ?? 'Esta sessão não tem uma fonte que faça esta operação.';
    throw unsupported(reason);
  }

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
    if (screen) lastScreen = screen;
    const nodes = seen.flatMap(result => result.nodes ?? []);
    for (const node of flatten(nodes)) if (node.source) readParts.add(`${node.source}.tree`);
    return { nodes, screen, loading: seen.some(result => result.loading),
      missing: [...results.flatMap(result => result.missing ? [result.missing] : []), ...seen.flatMap(result => result.partial ?? [])] };
  }

  /** Reads the screen as the agent will act on it: refs assigned, tree pruned, text compact. */
  async function observe(/** @type {any} */ options = {}) {
    const { nodes, screen, missing } = await gather({ scope: 'viewport', ...options });
    const withRefs = assignRefs(table, nodes);
    const inside = options.root ? [findSubtree(withRefs, options.root)].filter(Boolean) : [];
    const scoped = inside.length ? inside : withRefs;
    const shown = options.query ? filterNodes(scoped, options.query) : scoped;
    const { nodes: pruned, omitted } = pruneTree(shown, { maxNodes: options.maxNodes ?? LIMITS.maxNodes });
    const header = observationHeader({ obs: table.obs, platform, screen, count: flatten(pruned).filter(node => !node.note).length, omitted, missing, rootGone: Boolean(options.root) && !inside.length });
    const result = { obs: table.obs, screen, omitted, missing };
    return options.format === 'json' ? { ...result, header, nodes: pruned } : { ...result, text: compactText(pruned, header) };
  }

  /** A change is told only when both readings around the action succeeded, finished loading and lacked the same parts: otherwise a lost reading would pass for a change. */
  const partsLost = (/** @type {any} */ seen) => JSON.stringify(seen.missing.map((/** @type {any} */ gap) => gap.part).filter((/** @type {string} */ part) => part !== 'app'));
  const readingsAgree = (/** @type {any} */ before, /** @type {any} */ after) => Boolean(before && after && !before.loading && !after.loading && partsLost(before) === partsLost(after));

  const glance = async () => { const seen = await gather({ ...SIGNATURE_SCOPE }); return { ...seen, signature: contentSignature(seen.nodes, seen.screen) }; };

  /**
   * The element a ref points to. A ref that is gone is found again on the current screen by what it was (key, else role and name, narrowed by test id, then by the nearest place):
   * one clear match is used and told (an action with an effect needs it to be the only one of that kind), otherwise the actionable elements there are now are offered. `view` carries the one reading the call makes.
   */
  const labelled = (/** @type {any[]} */ nodes) => nodes.map(node => ({ id: node.ref, name: `${node.role} "${node.name ?? node.value ?? ''}"` }));
  const actionable = (/** @type {any[]} */ nodes) => labelled(nodes.filter(node => node.actions?.length).slice(0, OFFERED));

  async function locate(/** @type {string} */ ref, /** @type {{ seen?: any }} */ view, /** @type {boolean} */ acting = false) {
    const live = resolveRef(table, ref);
    if (live) return live;
    const old = table.past.get(ref);
    view.seen ??= await glance();
    const nodes = flatten(assignRefs(table, view.seen.nodes, { count: false })).filter(node => node.ref);
    const byKey = old?.key === undefined ? [] : nodes.filter(node => node.key === old.key);
    const candidates = byKey.length ? byKey : old ? nodes.filter(node => node.role === old.role && node.name === old.name) : [];
    const sameId = candidates.filter(node => node.id === old?.id);
    const pool = old?.id !== undefined && sameId.length ? sameId : candidates;
    const was = old ? centreOf(old.rect) : { x: 0, y: 0 };
    const away = (/** @type {any} */ node) => Math.hypot(centreOf(node.rect).x - was.x, centreOf(node.rect).y - was.y);
    const [first, second] = [...pool].sort((a, b) => away(a) - away(b));
    if (first && (!second || (!acting && away(first) <= away(second) / 2))) return { ...resolveRef(table, first.ref), reencontrado: `${old.name ? `"${old.name}"` : old.role}` };
    return { ask: pool.length ? 'AMBIGUOUS' : 'NOT_FOUND', options: pool.length ? labelled(pool) : actionable(nodes) };
  }

  /** The one element the text names (`namedNodes`), with refs given as an observation would; otherwise what to ask, with the options. */
  function byName(/** @type {any} */ seen, /** @type {string} */ text) {
    const nodes = assignRefs(table, seen.nodes, { count: false });
    const chosen = namedNodes(nodes, text);
    if (chosen.length === 1) return resolveRef(table, chosen[0].ref);
    if (!chosen.length) return { ask: 'NOT_FOUND', options: actionable(flatten(nodes).filter(node => node.ref)) };
    return { ask: 'AMBIGUOUS', options: chosen.map(node => ({ id: node.ref, name: `${node.role} "${node.name ?? node.value}" (${whereabouts(node, nodes)})` })) };
  }

  let lastActed = -Infinity;
  /** The named element; right after an action the next screen may still be opening, so one that is not there yet is looked for a little longer before being told missing. */
  async function namedSoon(/** @type {{ seen?: any }} */ view, /** @type {string} */ text, /** @type {string} */ by) {
    let found = byName(view.seen, text);
    for (let looks = 0; by !== 'person' && 'ask' in found && found.ask === 'NOT_FOUND' && looks < OPENING_LOOKS && now() - lastActed < OPENING_MS; looks++) {
      await sleep(FIRST_LOOK_MS);
      view.seen = await glance();
      found = byName(view.seen, text);
    }
    return found;
  }

  async function record(/** @type {string} */ op, /** @type {any} */ args, /** @type {any} */ entry, /** @type {boolean} */ ok, /** @type {number} */ started, /** @type {string} */ by, /** @type {any} */ failure) {
    if (!log || !CHANGING.has(op) || by === 'person') return;
    const target = entry ? { ref: entry.ref, ...(entry.role ? { role: entry.role } : {}), ...(entry.name ? { label: entry.name } : {}), rect: entry.rect } : undefined;
    const page = op === 'navigate' && typeof args.url === 'string' ? safeUrl(args.url) : null;
    const screen = lastScreen ? { w: lastScreen.w, h: lastScreen.h } : undefined;
    const extra = { direction: args.direction, key: args.key, url: args.url, at: !entry };
    await log({ channel: 'activity', severity: ok ? 'info' : 'warn', message: activityText(op, entry, extra), ts: new Date(now()).toISOString(),
      detail: { verb: op, ...(target ? { target } : {}), ...(!entry && args.at ? { at: { x: args.at.x, y: args.at.y } } : {}), ...(screen ? { screen } : {}), ...(page ? { url: page.url } : {}), ok, ...(failure?.code ? { code: failure.code, ...(typeof failure.details?.reason === 'string' ? { reason: failure.details.reason } : {}) } : {}), ms: Math.max(0, Math.round(now() - started)) } }).catch(() => {});
  }

  async function scrollUntil(/** @type {any} */ adapter, /** @type {any} */ entry, /** @type {any} */ args) {
    const needle = args.until.text?.toLowerCase();
    const limit = Math.min(args.maxScrolls ?? 10, MAX_SCROLLS);
    const reached = (/** @type {any[]} */ nodes) => needle !== undefined && flatten(nodes).some(node => `${node.name ?? ''}\n${node.value ?? ''}`.toLowerCase().includes(needle)) !== (args.until.gone === true);
    let previous = '';
    let still = 0;
    for (let turn = 0; turn < limit; turn++) {
      const seen = await glance();
      if (reached(seen.nodes)) return { motivo: 'ACHADO', rolagens: turn };
      still = seen.signature === previous ? still + 1 : 0;
      if (still >= 2) return { motivo: 'FIM_DO_CONTEUDO', rolagens: turn };
      previous = seen.signature;
      await adapter.scroll(entry, args);
    }
    return { motivo: reached((await glance()).nodes) ? 'ACHADO' : 'LIMITE', rolagens: limit };
  }

  /**
   * The element a touch is about to press, made safe to press: when the keyboard covers its centre (or the centre is off the screen) the keyboard is dismissed (the platform's own way, else a tap on
   * an inert spot of the page), the element is found again where it is now and its fresh place is used. If it is still not reachable the touch is refused, never sent to another element.
   */
  async function reachable(/** @type {any} */ adapter, /** @type {any} */ entry, /** @type {any} */ seen) {
    const covered = (/** @type {any} */ view, /** @type {any} */ rect) => {
      const point = centreOf(rect), keyboard = keyboardOf(view?.nodes ?? []), screen = view?.screen ?? lastScreen;
      return Boolean(keyboard && within(point, keyboard.rect)) || Boolean(screen && (point.x < 0 || point.y < 0 || point.x > screen.w || point.y > screen.h));
    };
    const same = (/** @type {any} */ node) => entry.key !== undefined ? node.key === entry.key : node.role === entry.role && node.name === entry.name;
    // The page moves when the keyboard opens or closes: the element is looked up where it is now, nearest to where it was.
    const placed = (/** @type {any} */ view) => {
      const was = centreOf(entry.rect), found = flatten(view?.nodes ?? []).filter(same).filter(node => node.rect);
      return found.sort((a, b) => Math.hypot(centreOf(a.rect).x - was.x, centreOf(a.rect).y - was.y) - Math.hypot(centreOf(b.rect).x - was.x, centreOf(b.rect).y - was.y))[0];
    };
    const here = placed(seen);
    const current = here ? { ...entry, rect: here.rect } : entry;
    if (!covered(seen, current.rect)) return current;
    await native?.dismissKeyboard?.().catch(() => {});
    await sleep(KEYBOARD_SETTLE_MS);
    let view = await glance().catch(() => undefined);
    const keyboard = keyboardOf(view?.nodes ?? []);
    if (keyboard) {
      const inert = flatten(view.nodes).find(node => INERT_ROLES.has(node.role) && node.rect?.w > 0 && node.rect?.h > 0 && !node.actions?.length && !within(centreOf(node.rect), keyboard.rect));
      if (inert) { await adapter.tap({ ...inert }, {}); await sleep(KEYBOARD_SETTLE_MS); view = await glance().catch(() => undefined); }
    }
    const now = placed(view);
    if (!now || covered(view, now.rect)) throw new RunnerError('TARGET_COVERED');
    return { ...entry, rect: now.rect };
  }

  /** `by` is who asks: what the agent does is told in the session's activity, what the person does on the screen is not. */
  function send(/** @type {string} */ op, /** @type {any} */ args = {}, { by = 'agent' } = {}) {
    return (by === 'person' ? enqueuePerson : enqueue)(async () => {
      // An element named by its text is found on the reading the action makes anyway: no separate observation first.
      const named = args.target !== undefined && args.ref === undefined && args.at === undefined;
      const view = { seen: named ? await glance() : undefined };
      let entry = named ? await namedSoon(view, args.target, by) : args.ref !== undefined ? await locate(args.ref, view, true) : undefined;
      if (entry && 'ask' in entry) return { ok: false, ...entry, obs: table.obs };
      if (op === 'type' && entry?.state?.secure && entry.state.system) throw new RunnerError('FORBIDDEN_TARGET');
      const toEntry = typeof args.to === 'string' ? await locate(args.to, view, true) : undefined;
      if (toEntry && 'ask' in toEntry) return { ok: false, ...toEntry, obs: table.obs };
      const started = now();
      const words = { direction: args.direction, key: args.key, url: args.url, at: !entry };
      // An element the page no longer has under that ref is found again once, then the action goes to where it is now.
      for (let retried = false; ; retried = true) try {
        const adapter = route(op, entry);
        // The page scrolls an element into view itself; only a device screen has a keyboard that can cover it.
        const reach = entry && TOUCHES.has(op) && !entry.state?.focused && adapter !== web;
        // Typing always changes the field, so text ops skip the before/after readings that only say whether the screen changed.
        const watch = args.check !== false && !TEXT_OPS.has(op);
        const before = view.seen ?? (watch || reach ? await glance().catch(() => undefined) : undefined);
        let extra = {}, unconfirmed = false;
        const target = reach ? await reachable(adapter, entry, before ?? await glance().catch(() => undefined)) : entry;
        // A touch made inside the page does not go through the screen, so nothing over the app gets in its way.
        if (by !== 'person' && TOUCHES.has(op) && adapter !== web) await native?.clearOfBanner?.(target, args);
        if (op === 'scroll' && args.until) extra = await scrollUntil(adapter, entry, args);
        else unconfirmed = (await adapter[op](target, { ...args, toEntry }))?.confirmado === false;
        const after = watch && before && await glance().catch(() => undefined);
        lastActed = now();
        await record(op, args, entry, true, started, by);
        const verified = readingsAgree(before, after);
        return { ok: true, resumo: activityText(op, entry, words), ...(verified ? { mudou: after.signature !== before.signature } : watch || unconfirmed ? { confirmado: false } : {}), obs: table.obs, ...extra };
      } catch (error) {
        if (error?.code === 'STALE_REF' && entry && !retried) {
          table.past.set(entry.ref, entry);
          table.entries.delete(entry.ref);
          view.seen = undefined;
          entry = await locate(entry.ref, view, true);
          if ('ask' in entry) return { ok: false, ...entry, obs: table.obs };
          continue;
        }
        if (error?.code !== 'STALE_REF') await record(op, args, entry, false, started, by, error);
        if (error?.code === 'STALE_REF') return { ok: false, ask: 'NOT_FOUND', options: actionable(flatten(assignRefs(table, (await glance().catch(() => ({ nodes: [] }))).nodes, { count: false }))), obs: table.obs };
        throw error;
      }
    });
  }

  /** Changes the device's own state: `kind` and `op` name it, `params` are checked against the catalog, a destructive one needs the approval token (the window passes `confirmed`: the person already confirmed on the screen). */
  async function operate(/** @type {string} */ kind, /** @type {string} */ name, /** @type {any} */ args = {}, { by = 'agent', confirmed = false } = {}) {
    const spec = /** @type {any} */ (DEVICE_OPS)[kind]?.[name];
    const params = validateParams(kind, name, args.params ?? {});
    const key = opKey(kind, name);
    return enqueue(async () => {
      const entry = operationOf(operations, key);
      if (typeof entry?.run !== 'function') throw unsupported(entry?.unsupported ?? 'Nenhuma das fontes desta sessão implementa esta operação.');
      const app = spec.props.app ? params.app ?? operations.appId : undefined;
      if (spec.guard && spec.props.app && !app) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o app: esta sessão não tem um app conhecido.' });
      if (spec.guard && !confirmed) approvals.require(`${spec.guard}|${app ?? ''}`, args.confirm, { op: spec.guard, ...(app ? { app } : {}) });
      const started = now();
      const note = async (/** @type {boolean} */ ok) => by === 'person' ? undefined : log?.({ channel: 'activity', severity: ok ? 'info' : 'warn', message: spec.label, ts: new Date(now()).toISOString(),
        detail: { verb: 'operate', op: key, ok, ms: Math.max(0, Math.round(now() - started)) } }).catch(() => {});
      try {
        const result = await entry.run({ ...params, ...(app ? { app } : {}) });
        await note(true);
        return { ok: true, resumo: spec.label, ...(result === undefined ? {} : { resultado: result }), ...(entry.degraded ? { limite: entry.degraded } : {}) };
      } catch (error) { await note(false); throw error; }
    });
  }

  function wait(/** @type {any} */ args) {
    const { for: want = {}, timeoutMs = 10000, intervalMs = 500 } = args;
    const selective = Boolean(want.text || want.ref || want.role || want.name);
    if (!selective && want.url === undefined && !want.idle) throw new RunnerError('ARGUMENT_INVALID');
    return enqueue(async () => {
      const entry = want.ref ? await locate(want.ref, {}) : undefined;
      if (entry && 'ask' in entry) return { ok: false, ...entry, obs: table.obs };
      const limit = now() + Math.min(timeoutMs, 60000);
      const has = (/** @type {string} */ haystack, /** @type {string} */ needle) => haystack.toLowerCase().includes(needle.toLowerCase());
      const find = (/** @type {any[]} */ nodes) => flatten(nodes).find(node => (!want.text || has(`${node.name ?? ''}\n${node.value ?? ''}`, want.text)) && (!want.role || node.role === want.role) &&
        (!want.name || has(node.name ?? '', want.name)) && (!entry || (entry.key !== undefined ? node.key === entry.key : node.role === entry.role && node.name === entry.name)));
      let previous, previousLook, last, pause = 0, unseen, failures = 0;
      const late = Symbol('late');
      // What is on the screen instead, as an observation tells it: the caller sees a dialog or another page at once, with refs to act on, and does not read the screen again.
      const timedOut = () => ({ ok: false, motivo: 'TIMEOUT', resumo: last ? compactText(pruneTree(assignRefs(table, last.nodes, { count: false }), { maxNodes: TIMEOUT_NODES }).nodes, '').trim() : '', ...(unseen ? { naoLido: unseen } : {}) });
      for (;;) {
        // The deadline holds even when one reading is slow: the wait answers on time and the queue moves on.
        let timer;
        const seen = await Promise.race([glance().catch(error => ({ error })), new Promise(resolve => { timer = setTimeout(resolve, Math.max(0, limit - now()), late); })]).finally(() => clearTimeout(timer));
        if (seen === late) return timedOut();
        // One lost reading is not the answer: it is read again, and only a control that keeps failing is told.
        if (seen.error) {
          if (++failures >= LOST_READINGS || now() >= limit) throw seen.error;
          await sleep(Math.min(intervalMs, Math.max(0, limit - now())));
          continue;
        }
        failures = 0;
        unseen = want.gone ? unread(seen) : undefined;
        const found = selective ? find(seen.nodes) : undefined;
        const matched = !selective || (want.gone ? !found && !unseen : Boolean(found));
        const there = want.url === undefined || (typeof web?.url === 'function' && has(String(await web.url()), want.url));
        if (matched && there && (!want.idle || (seen.signature === previous && !seen.loading))) {
          return { ok: true, ...(found && !want.gone ? { achado: `${found.role}${found.name ? ` "${found.name}"` : ''}` } : {}) };
        }
        previous = seen.signature;
        last = seen;
        if (now() >= limit) return timedOut();
        // Looks again soon and slows down while nothing changes; a still screen is judged at the asked pace, or a pause in an animation would pass for it.
        const changed = seen.signature !== previousLook;
        previousLook = seen.signature;
        pause = want.idle ? intervalMs : changed ? Math.min(FIRST_LOOK_MS, intervalMs) : Math.min(pause * 2, intervalMs);
        await sleep(Math.min(pause, Math.max(0, limit - now())));
      }
    });
  }

  /** One event of a finger or pointer that follows the person's: it goes straight to the device (never behind a queued gesture) and the ones the window sends arrive in order. */
  function touch(/** @type {{ phase: 'down' | 'move' | 'up' | 'cancel', x: number, y: number }} */ { phase, x, y }) {
    const adapter = present().map(([, candidate]) => candidate).find(candidate => typeof candidate.touch === 'function' && candidate.liveTouch?.() !== false);
    if (!adapter) throw unsupported('Este aparelho não segue o dedo ao vivo; o gesto acontece ao soltar.');
    return adapter.touch(phase, x, y);
  }

  const shot = () => enqueue(async () => {
    const adapter = route('screenshot', undefined);
    return adapter.screenshot();
  });

  return {
    capabilities, idle: () => Promise.all([queue, personQueue]), observe: (/** @type {any} */ options) => enqueue(() => observe(options)), send, touch, operate, wait, screenshot: shot, table,
    grant: approvals.grant,
    deny: approvals.deny,
  };
}
