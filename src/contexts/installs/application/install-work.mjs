import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { once } from '../../../shared/domain/values/state/once.mjs';
import { assertInstallable } from '../domain/install-compat.mjs';
import { openWarning } from '../domain/install-operation.mjs';
import { forgetInstalledBuild } from '../infrastructure/installed-apps.mjs';
import { PHASE_STAGES } from './install-app.constants.mjs';
import { codeOf } from './install-failure.mjs';

/** Carries one recorded install to the device: a file that is already built, or a Branch built by the session engine. */
export function createInstallWork({ change, confirmReplace, coordinator, devices, note, plan, readPackage, root, stamp }) {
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

  return { installFile, installBranch };
}
