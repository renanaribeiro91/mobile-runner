import { setTimeout as delay } from 'node:timers/promises';
import { openWarning } from '../../../installs/domain/install-operation.mjs';
import { installedBuild, installedStamp } from '../../../installs/infrastructure/installed-apps.mjs';
import { LIVE_RELOAD_CODES } from '../../../source/domain/live-reload.mjs';

const FIRST_SCREEN_POLL_MS = 100;

/** Puts the app of a session on its device and opens it. */
export function createAppOnDevice({ devices, endPhase, firstScreenMs, installOptions, noteInstall, persistExtra, phase, root, watchLateFirstScreen }) {
  /** The Install screen: the app goes to the device and opens once to check; what the session records of it. */
  async function installToKeep({ entry, intent, signal }, target, receipt, onLocked) {
    await phase(entry, 'PHASE_INSTALL', `Instalando ${receipt.appId} em ${target.name}.`);
    await noteInstall(entry, intent, target, receipt, await devices.installApp(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked)));
    await phase(entry, 'PHASE_VALIDATE', `Abrindo ${receipt.appId} para conferir.`);
    let crash;
    const warning = await devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked }).then(() => undefined, error => { crash = error?.details?.cause; return signal.aborted ? 'INSTALL_OPEN_CANCELLED' : openWarning(error?.code); });
    await endPhase(entry);
    if (warning === 'INSTALL_OPENED_AND_CLOSED') await phase(entry, warning, crash ? `O app abriu e fechou logo em seguida. Causa: ${crash}` : 'O app abriu e fechou logo em seguida, e o aparelho não registrou a causa.', 'warn');
    const os = await devices.osVersion?.(intent.platform, target.id);
    return { installed: { at: new Date().toISOString(), appId: receipt.appId, sha256: receipt.sha256, device: { id: target.id, name: target.name, ...(os ? { os } : {}) }, ...(warning ? { warning } : {}) } };
  }

  async function openForSession({ entry, intent, signal }, target, receipt, onLocked) {
    // The same build the Runner put there, still the last install the device knows (its own record of the install matches), and still there: nothing to send, only open it.
    // A device that keeps no such record (the Simulator, an iPhone) cannot prove nobody installed another build since, so it installs again.
    const stamp = receipt.sha256 ? await devices.installStamp?.(intent.platform, target.id, receipt.appId) : undefined;
    const onDevice = Boolean(stamp) && await installedBuild(root, target.id, receipt.appId, intent.androidUser) === receipt.sha256
      && await installedStamp(root, target.id, receipt.appId, intent.androidUser) === stamp
      && await devices.appInstalled?.(intent.platform, target.id, receipt.appId, { androidUser: intent.androidUser }) === true;
    if (onDevice) {
      await phase(entry, 'PHASE_INSTALL', `${receipt.appId} já está em ${target.name} com este mesmo app: só abrindo.`);
      return devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked });
    }
    await phase(entry, 'PHASE_INSTALL', `Instalando e abrindo ${receipt.appId} em ${target.name}.`);
    const launched = await devices.installAndLaunch(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked));
    await noteInstall(entry, intent, target, receipt, launched);
    // Only the Install screen leaves an app that works without the Runner: a Branch or Develop app goes when its session stops.
    entry.installedForSession = { platform: intent.platform, device: target.id, name: target.name, appId: receipt.appId, user: intent.androidUser };
    return launched;
  }

  /** No screenshot exists on a physical device: the WebView reaching the dev server through the session's route is the proof. */
  async function awaitFirstScreen({ entry, signal }) {
    if (!entry.liveProxy || entry.liveProxy.requests()) return;
    await phase(entry, 'PHASE_FIRST_REQUEST', 'Aguardando o app abrir a primeira tela (até 1 minuto).');
    for (const end = Date.now() + firstScreenMs; !entry.liveProxy.requests() && Date.now() < end;) await delay(FIRST_SCREEN_POLL_MS, undefined, { signal });
    await endPhase(entry);
    // Never silent: the app did not ask for its first screen, and the last thing it said is the likeliest reason.
    if (entry.liveProxy.requests()) return;
    await persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.noFirstScreen });
    watchLateFirstScreen(entry, Date.now());
    if (!entry.liveProxy.requests()) await phase(entry, 'APP_FIRST_SCREEN_TIMEOUT', `O app não abriu a primeira tela em 1 minuto.${entry.lastConsoleError ? ` Último erro do console: ${entry.lastConsoleError}` : ' O console do app não registrou erro.'}`, 'warn');
  }

  return { installToKeep, openForSession, awaitFirstScreen };
}
