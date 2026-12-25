import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { assertInstallable, installProblem, platformOfFile } from '../domain/install-compat.mjs';
import { CANCELLABLE_STATES, advance, isActive, newOperation, openWarning, record, sameRequest } from '../domain/install-operation.mjs';
import { once } from '../../../shared/domain/values/once.mjs';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { createInstallStore } from '../infrastructure/install-store.mjs';
import { forgetInstalledBuild } from '../infrastructure/installed-apps.mjs';

const PHASE_STAGES = { PHASE_BUILD: 'BUILDING', PHASE_BUILD_REUSED: 'BUILDING', PHASE_JDK_INSTALL: 'BUILDING', PHASE_ARTIFACT: 'BUILDING', PHASE_DEVICE: 'INSTALLING', PHASE_INSTALL: 'INSTALLING', PHASE_VALIDATE: 'VALIDATING' };
const codeOf = error => /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : 'INSTALL_FAILED';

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
    await store.save(operation);
    emit({ event: 'install.state', payload: operation });
    return operation;
  }
  const note = (id, message, severity = 'info', code) => change(id, null, { severity, message, ...(code ? { code } : {}) });

  /** The device the file would go to and whether it can work there, before anything is installed. */
  async function check({ path: file, device }) {
    const app = await readPackage(file);
    const platform = platformOfFile(app.kind);
    const target = (await devices.listTargets(platform)).find(item => item.id === device);
    requireCondition(target, 'DEVICE_SELECTION_REQUIRED');
    const facts = target.state === 'ATTACHED' ? await devices.deviceFacts(platform, target.id) : { platform, physical: Boolean(target.physical) };
    return { platform, kind: app.kind, appId: app.appId, name: app.name || path.basename(file), device: { id: target.id, name: target.name }, problem: installProblem(app, facts) };
  }

  async function targetFor(platform, requested) {
    const target = devices.chooseTarget(await devices.listTargets(platform), requested);
    requireCondition(target, requested ? 'DEVICE_SELECTION_REQUIRED' : 'INSTALL_NO_DEVICE');
    requireCondition(target.state !== 'IMAGE_MISSING', 'AVD_IMAGE_MISSING');
    return { id: target.id, name: target.name };
  }
  const identityOf = (platform, device) => devices.deviceIdentity?.(platform, device.id) ?? device.id;

  async function draft(request) {
    if (request.intent) {
      const { intent } = request;
      requireCondition(intent?.sourceMode === 'ref' && ['android', 'ios'].includes(intent.platform), 'INSTALL_BRANCH_REQUIRED');
      const device = await targetFor(intent.platform, intent.device);
      return { kind: 'branch', platform: intent.platform, device, identity: await identityOf(intent.platform, device), request: { intent: { ...intent, device: device.id } },
        source: { kind: 'branch', repositoryId: intent.repositoryId, stage: intent.stage, ...(intent.variant ? { variant: intent.variant } : {}), ref: intent.ref } };
    }
    requireCondition(typeof request.path === 'string' && request.path, 'INSTALL_FILE_UNREADABLE');
    const app = await readPackage(request.path);
    const platform = platformOfFile(app.kind);
    requireCondition(platform, 'INSTALL_FILE_UNSUPPORTED');
    requireCondition(app.appId, 'INSTALL_FILE_UNREADABLE');
    const device = await targetFor(platform, request.device);
    return { kind: 'file', platform, device, identity: await identityOf(platform, device), request: { path: request.path, device: device.id, ...(request.androidUser !== undefined ? { androidUser: request.androidUser } : {}) },
      source: { kind: 'file', name: app.name || path.basename(request.path), appId: app.appId, ...(app.version ? { version: app.version } : {}) } };
  }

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

  async function installFile(operation, signal) {
    const { path: file, device, androidUser } = operation.request;
    const app = await readPackage(file);
    const { platform } = operation;
    await note(operation.id, `Preparando ${operation.device.name}.`);
    const target = await devices.ensureTarget(platform, device, { signal });
    assertInstallable(app, await devices.deviceFacts(platform, target.id));
    signal.throwIfAborted();
    await change(operation.id, 'INSTALLING', { severity: 'info', message: `Instalando ${app.appId} em ${target.name}.` });
    const onLocked = once(() => note(operation.id, `${target.name} está bloqueado. Desbloqueie a tela: o app abre assim que desbloquear.`, 'warn', 'DEVICE_LOCKED'));
    const put = await devices.installApp(platform, target.id, file, app.appId, { signal, androidUser, onLocked,
      onProgress: message => note(operation.id, message), confirm: request => confirmReplace({ ...request, deviceName: target.name }, signal) });
    await forgetInstalledBuild(root, target.id, app.appId, androidUser);
    if (put?.reinstalled) await note(operation.id, 'App reinstalado do zero (dados do app no aparelho apagados).');
    if (put?.kept) await note(operation.id, `O app que já estava em ${target.name} ${put.kept === 'store' ? 'veio da loja' : 'não é uma versão de desenvolvimento'} e você não permitiu apagá-lo: o Runner instalou por cima e os dados dele foram mantidos.`, 'warn', 'APP_KEPT');
    await change(operation.id, 'VALIDATING', { severity: 'info', message: `Abrindo ${app.appId} para conferir.` });
    const warning = await devices.launchApp(platform, target.id, app.appId, { signal, androidUser, onLocked }).then(() => undefined, error => signal.aborted ? 'INSTALL_OPEN_CANCELLED' : openWarning(error?.code));
    // The app is on the device: a cancel now only stops opening it, and the result says so.
    return { installed: { at: stamp(), appId: app.appId, device: { id: target.id, name: target.name } }, ...(warning ? { warning } : {}) };
  }

  async function installBranch(operation, signal) {
    const { intent } = operation.request;
    const report = await plan(intent, { install: true });
    if (report.status !== 'READY') throw new RunnerError(report.items?.find(item => !['ok', 'warn'].includes(item.status))?.code ?? 'PREFLIGHT_NOT_READY');
    // Phases arrive without waiting for each other: one at a time keeps them in the order they happened.
    let phases = Promise.resolve();
    const onPhase = ({ code, message, severity }) => { phases = phases
      .then(() => change(operation.id, PHASE_STAGES[code], { severity, code, message: Array.isArray(message) ? message.join('\n') : message }))
      .catch(error => note(operation.id, 'Uma etapa chegou fora de ordem e foi ignorada.', 'warn', codeOf(error)))
      .catch(() => {}); };
    const result = await coordinator.installBranch(intent, { planDigest: report.planDigest, signal, id: operation.id, onPhase });
    await phases;
    requireCondition(result.installed, 'INSTALL_NO_DEVICE');
    const { device, appId, warning, cleanupFailed } = result.installed;
    await change(operation.id, null, null, { source: { ...operation.source, commit: result.commitSha.slice(0, 7), ...(result.appVersion ? { version: result.appVersion } : {}) } });
    return { installed: { at: result.installed.at, appId, device: { id: device.id, name: device.name } }, ...(warning ? { warning } : {}), ...(cleanupFailed ? { cleanupFailed } : {}) };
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
