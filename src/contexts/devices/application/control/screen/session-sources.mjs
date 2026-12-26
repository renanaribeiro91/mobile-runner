// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { allOpKeys } from '../../../domain/control/environment/device-ops.mjs';
import { controlAction } from '../../../domain/identity/state/device-states.mjs';
import { PROBLEM_STATES } from '../../../domain/identity/state/device-states.constants.mjs';
import { OPS, SESSION_SOURCES } from '../../session/control/device-control.constants.mjs';
import { NO_SOURCE } from './session-sources.constants.mjs';

export const unsupported = (/** @type {string} */ reason) => new RunnerError('OPERATION_UNSUPPORTED', { reason });

/** Opening the app again is closing it and opening it, on every platform: the tables have no op of their own for it, and a table that cannot close the app says why for it too. */
const operationOf = (/** @type {any} */ operations, /** @type {string} */ key) => key !== 'app.relaunch' ? operations?.[key]
  : typeof operations?.['app.terminate']?.run === 'function' && typeof operations?.['app.launch']?.run === 'function'
    ? { run: async (/** @type {any} */ params) => { await operations['app.terminate'].run(params); await operations['app.launch'].run(params); } }
    : operations?.['app.terminate'];

/** What the sources of one session (the device and the page) can do, why not, and which one does each thing. @param {{ native?: any, web?: any, operations?: any, platform: string }} deps */
export function createSessionSources({ native, web, operations, platform }) {
  const adapters = { native, web };
  const present = () => /** @type {[string, any][]} */ (Object.entries(adapters).filter(([, adapter]) => adapter));
  /** The first answer the sources give. @param {(adapter: any) => any} ask */
  const first = ask => present().map(([, adapter]) => ask(adapter)).find(Boolean);

  function gestures(/** @type {string | undefined} */ waiting) {
    /** @type {Record<string, any>} */
    const ops = {};
    for (const op of OPS) {
      if (waiting) { ops[op] = { via: null, notReady: true, reason: waiting }; continue; }
      const via = present().filter(([, adapter]) => typeof adapter[op] === 'function');
      if (!via.length) { ops[op] = { via: null, reason: first(adapter => adapter.unsupported?.[op]) ?? NO_SOURCE }; continue; }
      const degraded = via.map(([, adapter]) => adapter.degraded?.[op]).find(Boolean);
      ops[op] = { via: via.map(([name]) => name).join('+'), ...(degraded ? { degraded: true, reason: degraded } : {}) };
    }
    return ops;
  }

  function changes() {
    return Object.fromEntries(allOpKeys().map(key => {
      const entry = operationOf(operations, key);
      return [key, typeof entry?.run === 'function' ? { via: operations.via, ...(entry.degraded ? { degraded: true, reason: entry.degraded } : {}) } : { via: null, reason: entry?.unsupported ?? NO_SOURCE }];
    }));
  }

  function capabilities() {
    const state = first(adapter => adapter.state?.()) ?? 'ready';
    const reason = state === 'ready' ? undefined : first(adapter => adapter.reason?.()) ?? 'O controle do aparelho ainda não está pronto.';
    const code = state === 'failed' ? 'CONTROL_NOT_READY' : PROBLEM_STATES.has(state) ? first(adapter => adapter.problem?.()) : undefined;
    const action = controlAction(state);
    const mode = first(adapter => adapter.mode?.()), modeReason = first(adapter => adapter.fallback?.()), modeCode = first(adapter => adapter.fallbackCode?.());
    const openOnNetwork = Boolean(first(adapter => adapter.openOnNetwork?.() === true));
    const liveTouch = Boolean(first(adapter => typeof adapter.touch === 'function' && adapter.liveTouch?.() !== false));
    return { platform, state, liveTouch, ...(code ? { code } : {}), ...(reason ? { reason } : {}), ...(action ? { action } : {}), ...(mode ? { mode } : {}), ...(modeReason ? { modeReason } : {}),
      ...(modeCode ? { modeCode } : {}), ...(openOnNetwork ? { openOnNetwork } : {}), ops: gestures(reason), operations: changes() };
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

  /** What changes the device's own state, or why this session has nothing that does. */
  function operation(/** @type {string} */ key) {
    const entry = operationOf(operations, key);
    if (typeof entry?.run !== 'function') throw unsupported(entry?.unsupported ?? NO_SOURCE);
    return entry;
  }

  /** The source that follows the person's finger. */
  function toucher() {
    const adapter = present().map(([, candidate]) => candidate).find(candidate => typeof candidate.touch === 'function' && candidate.liveTouch?.() !== false);
    if (!adapter) throw unsupported('Este aparelho não segue o dedo ao vivo; o gesto acontece ao soltar.');
    return adapter;
  }

  return { present, capabilities, route, operation, toucher };
}
