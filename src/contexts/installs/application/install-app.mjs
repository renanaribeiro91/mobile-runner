import { randomUUID } from 'node:crypto';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { advance, isActive, newOperation, record, sameRequest } from '../domain/install-operation.mjs';
import { CANCELLABLE_STATES } from '../domain/install-operation.constants.mjs';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { createInstallStore } from '../infrastructure/install-store.mjs';
import { codeOf } from './install-failure.mjs';
import { createInstallRequests } from './install-request.mjs';
import { createInstallWork } from './install-work.mjs';

/**
 * Installing is an operation with its own id, steps and result: it is recorded before any work, the device it goes to is chosen when it is created, one device takes one
 * install at a time (the same request asked again is the one already running; another one waits) and other devices run along. A file is read and checked against the device
 * before anything is sent; a Branch goes through the session engine (same plan, build and install) with no observer and no route. Opening the app is a last step of its own:
 * an app that closes by itself does not undo an install that worked.
 */
export function createInstaller({ confirmReplace = async () => false, root, devices, readPackage, coordinator, plan, emit = () => {}, now = () => new Date(), newId = randomUUID }) {
  const store = createInstallStore({ root, isActive });
  const running = new Map();
  const tails = new Map();
  const stamp = () => now().toISOString();

  async function change(id, next, entry, fields) {
    const current = store.get(id);
    if (!current || !isActive(current)) return current;
    let operation = next && next !== current.state ? advance(current, next, stamp(), fields) : { ...current, ...fields };
    if (entry) operation = record(operation, entry, stamp());
    // The screen hears it even when the disk refuses the history: the install did move on.
    try { await store.save(operation); } finally { emit({ event: 'install.state', payload: operation }); }
    return operation;
  }
  const note = (id, message, severity = 'info', code) => change(id, null, { severity, message, ...(code ? { code } : {}) });
  const { check, draft } = createInstallRequests({ devices, readPackage });
  const { installFile, installBranch } = createInstallWork({ change, confirmReplace, coordinator, devices, note, plan, readPackage, root, stamp });

  /** What `create` compares installs by for this request (the key and the request as the core resolves it), read once: it reads the file and the devices, so the screen derives the install in progress and the last one from the list it already follows. */
  async function match(request) {
    const { key, kind, request: resolved } = newOperation({ id: 'match', ...await draft(request) }, stamp());
    return { key, kind, request: resolved };
  }

  /** @returns {Promise<any>} the operation, already recorded; the work goes on behind it. */
  async function create(request) {
    await store.load();
    const operation = newOperation({ id: newId(), ...await draft(request) }, stamp());
    const same = store.list().find(item => isActive(item) && sameRequest(item, operation));
    if (same) return same;
    const saved = store.save(operation);
    const controller = new AbortController();
    const previous = tails.get(operation.key) ?? Promise.resolve();
    const finished = saved.then(() => previous).then(() => work(operation.id, controller)).catch(() => {});
    tails.set(operation.key, finished);
    running.set(operation.id, { controller, finished });
    await saved;
    emit({ event: 'install.state', payload: operation });
    return operation;
  }

  async function work(id, controller) {
    if (store.get(id)?.state !== 'QUEUED') return;
    try {
      await change(id, 'PREPARING', { severity: 'info', message: 'Preparando a instalação.' });
      const operation = store.get(id);
      const outcome = operation.kind === 'file' ? await installFile(operation, controller.signal) : await installBranch(operation, controller.signal);
      if (outcome.cleanupFailed) await note(id, errorMessages.INSTALL_CLEANUP_FAILED, 'warn', 'INSTALL_CLEANUP_FAILED');
      await change(id, 'DONE', { severity: outcome.warning ? 'warn' : 'info', message: 'App instalado.', ...(outcome.warning ? { code: outcome.warning } : {}) },
        { installed: outcome.installed, ...(outcome.warning ? { warning: outcome.warning } : {}), ...(outcome.cleanupFailed ? { cleanupFailed: true } : {}) });
    } catch (error) {
      if (controller.signal.aborted) await change(id, 'CANCELLED', { severity: 'info', message: 'Instalação cancelada.' });
      else {
        // The cause the tool gave reaches the person with what to do; the generic code is only for a cause nobody named.
        const code = codeOf(error);
        const cause = typeof error?.details?.cause === 'string' ? error.details.cause : undefined;
        await change(id, 'FAILED', { severity: 'error', code, message: `${errorMessages[code] ?? errorMessages.INSTALL_FAILED}${cause ? ` Causa: ${cause}` : ''}` }, { error: code, ...(cause ? { errorDetail: cause } : {}) });
      }
    } finally { running.delete(id); }
  }

  /** Stops what has not reached the device yet; from installing on it finishes, because stopping half way would leave the device in an unknown state. */
  async function cancel(id) {
    await store.load();
    const operation = store.get(id);
    requireCondition(operation, 'INSTALL_NOT_FOUND');
    if (!CANCELLABLE_STATES.has(operation.state)) return operation;
    const live = running.get(id);
    live?.controller.abort();
    if (operation.state === 'QUEUED') await change(id, 'CANCELLED', { severity: 'info', message: 'Instalação cancelada.' });
    else await live?.finished;
    return store.get(id);
  }

  /** Forgets the installs that ended (done, failed, cancelled or unknown); one still running stays and is reported. */
  async function remove(ids) {
    await store.load();
    const finished = ids.filter(id => store.get(id) && !isActive(store.get(id)));
    if (finished.length) await store.remove(finished);
    return { removed: finished, kept: ids.filter(id => store.get(id)) };
  }

  /** What was running when the Runner closed has no known end. */
  async function recover() {
    await store.load();
    for (const operation of store.list().filter(isActive)) {
      const unknown = advance(record(operation, { severity: 'warn', code: 'INSTALL_UNKNOWN', message: 'O Runner foi fechado durante a instalação: não dá para saber se terminou.' }, stamp()), 'UNKNOWN', stamp(), { warning: 'INSTALL_UNKNOWN' });
      await store.save(unknown);
    }
  }

  return { check, match, create, cancel, remove, recover, list: async () => { await store.load(); return store.list(); }, settled: id => running.get(id)?.finished ?? Promise.resolve() };
}
