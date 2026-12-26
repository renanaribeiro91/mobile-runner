// @ts-check
import { randomUUID } from 'node:crypto';
import { createApprovals } from '../../../../../shared/domain/sessions/approvals/approvals.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { DEVICE_OPS, opKey, validateParams } from '../../../domain/control/environment/device-ops.mjs';
import { assignRefs, createRefTable } from '../../../domain/screen/tree/nodes/refs.mjs';
import { compactText, observationHeader } from '../../../domain/screen/tree/nodes/text.mjs';
import { filterNodes, findSubtree, flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { pruneTree } from '../../../domain/screen/tree/pruning/prune.mjs';
import { LIMITS } from '../../../domain/screen/tree/nodes/tree.constants.mjs';
import { createElementFinder } from '../../control/screen/element-finder.mjs';
import { createKnownNotices } from '../../control/notices/known-notices.mjs';
import { createGesture } from '../../control/actions/gesture.mjs';
import { createReachableTarget } from '../../control/actions/reachable-target.mjs';
import { createScreenReader } from '../../control/screen/screen-reader.mjs';
import { createSessionSources } from '../../control/screen/session-sources.mjs';
import { createWorkQueue } from '../../../../../shared/process/execution/child/work-queue.mjs';
import { screenHead } from '../../../domain/screen/facts/screen-facts.mjs';
import { createScreenWait, waitable } from '../flow/screen-wait.mjs';

/**
 * The port an agent and the window share to see and drive one session's device: one queue so gestures never interleave, stable refs, what is supported
 * and why not, the person's approval of destructive ops and the activity line each change leaves in the session log.
 * An adapter is `{ [op](entry, args), observe(options) → { screen, nodes, loading? }, unsupported?, degraded?, state?(), url?() }`; `entry` is what the last observation recorded for `args.ref`.
 * `operations` changes the device's own state: `{ via, appId?, [kind.op]: { run(params), degraded? } | { unsupported } }`.
 * A destructive op waits for the person: `ask({ id, op, app })` tells the window, `grant(id)` is their yes (the code the agent repeats the op with) and `deny(id)` the no.
 * `notices` are the ones of this app the person let the agent close on the way.
 * @param {{ native?: any, web?: any, operations?: any, notices?: () => Promise<import('../../../domain/known-screens/known-screen.d.mts').KnownNotice[]>, log?: (event: any) => Promise<any>, ask?: (request: { id: string, op: string, app?: string }) => void, platform?: string, now?: () => number, sleep?: (ms: number) => Promise<void>, newToken?: () => string, refs?: ReturnType<typeof createRefTable> }} deps
 */
export function createDeviceControl({ native, web, operations, notices, log, ask, platform = web && !native ? 'web' : 'device', now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), newToken = randomUUID, refs: table = createRefTable() }) {
  const agentWork = createWorkQueue();
  // What the person does on the screen keeps its own order but never waits behind the agent's work (a screen reading can take seconds).
  const personWork = createWorkQueue();
  const approvals = createApprovals({ ask, now, newToken });
  const sources = createSessionSources({ native, web, operations, platform });
  const reader = createScreenReader({ sources, native, now });
  const { glance, unread } = reader;
  const finder = createElementFinder({ table, glance, now, sleep });
  const look = createScreenWait({ glance, unread, table, now, sleep, ...(typeof web?.url === 'function' ? { url: () => web.url() } : {}) });
  const clearing = createKnownNotices({ notices, table, sources, reader, log, now, sleep });
  const gesture = createGesture({ clearing, sources, reader, finder, reachable: createReachableTarget({ reader, native, sleep }), look, table, native, web, log, now, sleep });

  /** Reads the screen as the agent will act on it: refs assigned, tree pruned, text compact. */
  async function observe(/** @type {any} */ options = {}) {
    const { nodes, screen, missing } = await reader.read({ scope: 'viewport', ...options });
    const withRefs = assignRefs(table, nodes);
    const inside = options.root ? [findSubtree(withRefs, options.root)].filter(Boolean) : [];
    const scoped = inside.length ? inside : withRefs;
    const shown = options.query ? filterNodes(scoped, options.query) : scoped;
    const { nodes: pruned, omitted } = pruneTree(shown, { maxNodes: options.maxNodes ?? LIMITS.maxNodes, similar: options.maxNodes === undefined });
    const header = observationHeader({ obs: table.obs, platform, screen, count: flatten(pruned).filter(node => !node.note).length, omitted, missing, rootGone: Boolean(options.root) && !inside.length });
    const result = { obs: table.obs, screen, omitted, missing, ...screenHead(withRefs) };
    return options.format === 'json' ? { ...result, header, nodes: pruned } : { ...result, text: compactText(pruned, header) };
  }

  const send = (/** @type {string} */ op, /** @type {any} */ args = {}, { by = 'agent' } = {}) => (by === 'person' ? personWork : agentWork).run(() => gesture(op, args, by));

  /** Changes the device's own state: `kind` and `op` name it, `params` are checked against the catalog, a destructive one needs the approval token (the window passes `confirmed`: the person already confirmed on the screen). */
  async function operate(/** @type {string} */ kind, /** @type {string} */ name, /** @type {any} */ args = {}, { by = 'agent', confirmed = false } = {}) {
    const spec = /** @type {any} */ (DEVICE_OPS)[kind]?.[name];
    const params = validateParams(kind, name, args.params ?? {});
    const key = opKey(kind, name);
    return agentWork.run(async () => {
      const entry = sources.operation(key);
      const app = spec.props.app ? params.app ?? operations.appId : undefined;
      if (spec.guard && spec.props.app && !app) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o app: esta sessão não tem um app conhecido.' });
      if (spec.guard && !confirmed) approvals.require(`${spec.guard}|${app ?? ''}`, args.confirm, { op: spec.guard, ...(app ? { app } : {}) });
      const started = now();
      const note = async (/** @type {boolean} */ ok) => by === 'person' ? undefined : log?.({ channel: 'activity', severity: ok ? 'info' : 'warn', message: spec.label, ts: new Date(now()).toISOString(),
        detail: { verb: 'operate', op: key, ok, ms: Math.max(0, Math.round(now() - started)) } }).catch(() => {});
      try {
        reader.changedAt = now();
        const result = await entry.run({ ...params, ...(app ? { app } : {}) });
        await note(true);
        return { ok: true, resumo: spec.label, ...(result === undefined ? {} : { resultado: result }), ...(entry.degraded ? { limite: entry.degraded } : {}) };
      } catch (error) { await note(false); throw error; }
    });
  }

  function wait(/** @type {any} */ { for: want = {}, timeoutMs, intervalMs }) {
    if (!waitable(want)) throw new RunnerError('ARGUMENT_INVALID');
    return agentWork.run(async () => {
      const entry = want.ref ? await finder.locate(want.ref, {}) : undefined;
      if (entry && 'ask' in entry) return { ok: false, ...entry, obs: table.obs };
      // Something that appeared is there on the reading the last action ended with; leaving and standing still need a new one.
      const { clear, told } = clearing();
      const found = await look(want, { timeoutMs, intervalMs, entry, clear, seen: want.gone || want.idle ? undefined : reader.slowAndFresh() });
      return { ...found, ...told() };
    });
  }

  /** One event of a finger or pointer that follows the person's: it goes straight to the device (never behind a queued gesture) and the ones the window sends arrive in order. */
  function touch(/** @type {{ phase: 'down' | 'move' | 'up' | 'cancel', x: number, y: number }} */ { phase, x, y }) {
    const adapter = sources.toucher();
    reader.changedAt = now();
    return adapter.touch(phase, x, y);
  }

  return {
    capabilities: sources.capabilities, idle: () => Promise.all([agentWork.idle(), personWork.idle()]), observe: (/** @type {any} */ options) => agentWork.run(() => observe(options)), send, touch, operate, wait,
    screenshot: () => agentWork.run(async () => sources.route('screenshot', undefined).screenshot()), table,
    grant: approvals.grant, deny: approvals.deny,
  };
}
