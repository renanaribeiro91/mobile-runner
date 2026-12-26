import { dropInstalledApp, swapInstalledApp } from '../../../../../installs/infrastructure/installed-apps.mjs';

/** The app a session puts on the device, and its way out. */
export function createSessionApp({ confirmReplace, devices, phase, root, sessions }) {
  const installOptions = (entry, target, signal, intent, onLocked) => ({ signal, androidUser: intent.androidUser, onLocked,
    onProgress: message => phase(entry, 'INSTALL_PROGRESS', message),
    confirm: request => confirmReplace({ ...request, deviceName: target.name }, signal) });

  /** What the clean install did, told once: the app reinstalled from scratch, or kept because the person did not allow erasing a store app, or an environment's app replaced by another's with the same id. */
  async function noteInstall(entry, intent, target, receipt, put) {
    if (put?.reinstalled) await phase(entry, 'APP_REINSTALLED', 'App reinstalado do zero (dados do app no aparelho apagados).');
    if (put?.kept) await phase(entry, 'APP_KEPT', `O app que já estava em ${target.name} ${put.kept === 'store' ? 'veio da loja' : 'não é uma versão de desenvolvimento'} e você não permitiu apagá-lo: o Runner instalou por cima e os dados dele foram mantidos.`, 'warn');
    entry.keptOnDevice = put?.kept;
    const stamp = await devices.installStamp?.(intent.platform, target.id, receipt.appId);
    const previous = await swapInstalledApp(root, target.id, receipt.appId, intent.stage, receipt.sha256, { user: intent.androidUser, stamp });
    if (previous && previous !== intent.stage) await phase(entry, 'APP_REPLACED_OTHER_ENVIRONMENT', `O app de ${previous} foi substituído pelo de ${intent.stage}: os dois usam a mesma identificação.`, 'warn');
  }

  /** The app a session put on the device leaves with it, unless the person kept what was there or another live session runs the same app on the same device. */
  async function removeInstalledApp(entry) {
    const app = entry.installedForSession;
    entry.installedForSession = undefined;
    if (!app || entry.keptOnDevice) return;
    const shared = [...sessions.values()].some(other => other !== entry && !['STOPPED', 'FAILED'].includes(other.state.state) && other.installedForSession?.device === app.device && other.installedForSession.appId === app.appId);
    if (shared) return;
    if (await devices.uninstallApp?.(app.platform, app.device, app.appId, { androidUser: app.user })) {
      await dropInstalledApp(root, app.device, app.appId, app.user);
      await phase(entry, 'APP_REMOVED', `O app foi removido de ${app.name}: ele depende do Runner e não fica no aparelho depois que a sessão para.`).catch(() => {});
    } else await phase(entry, 'APP_REMOVE_FAILED', `Não foi possível remover o app de ${app.name}. Remova-o pelo aparelho, se não for mais usar.`, 'warn').catch(() => {});
  }

  return { installOptions, noteInstall, removeInstalledApp };
}
