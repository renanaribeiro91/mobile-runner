import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { once } from '../../../../../shared/domain/values/once.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';
import { ownedPath } from '../../../../../shared/files/owned-paths.mjs';
import { monitorApp } from '../../../../devices/infrastructure/app/app-monitor.mjs';
import { isPhysicalIos } from '../../../../devices/infrastructure/ios/device/devicectl.mjs';
import { assertInstallable } from '../../../../installs/domain/install-compat.mjs';
import { isPackagedPhone } from '../../../../installs/infrastructure/packaged-phones.mjs';
import { createAppConsole } from './app-console.mjs';
import { createAppOnDevice } from './app-on-device.mjs';
import { serverBeforeDevice } from '../web/dev-server.mjs';
import { remoteRequests } from '../routing/device-routes.mjs';
import { createNativeAppBuild } from './native-app-build.mjs';
import { createNativeRecovery } from './native-recovery.mjs';

/** Android and iPhone: build, install, open and follow the app. */
export function createNativeRun({ appMonitorMs, artifactCollector, buildCache, checkScreen, closeControl, closeRoutes, deviceBack, devices, emulatorDns, endPhase, failOnExit, firstScreenMs, hostFor, hostProfile, present, whileConnected, installOptions, nativeBuilder, networkPollMs, networkRecheckMs, noteInstall, notePage, observeApp, packageReader, persist, persistExtra, phase, prepareControl, recordObserved, reportAppStatus, restartDevServer, root, routeKnown, runnerNote, setState, startBranchObserver, startHostServer, startNativeLiveReload, stop, takeDevice, watchLateFirstScreen }) {
  const { trackInputs, buildApp } = createNativeAppBuild({ artifactCollector, buildCache, nativeBuilder, persist, phase, root });
  const { installToKeep, openForSession, awaitFirstScreen } = createAppOnDevice({ devices, endPhase, firstScreenMs, installOptions, noteInstall, persistExtra, phase, root, watchLateFirstScreen, whileConnected });
  const { followConsole } = createAppConsole({ devices, notePage, observeApp, phase, recordObserved, routeKnown });
  const { enableRecovery } = createNativeRecovery({ closeControl, closeRoutes, deviceBack, devices, emulatorDns, hostFor, networkPollMs, networkRecheckMs, phase, restartDevServer, root });

  const sessionOf = entry => ({ ...entry.state, stop: () => stop(entry.id) });
  const requireDevServer = entry => requireCondition(!entry.devServerExited, 'MFE_PROCESS_EXITED');
  const settle = (entry, extra) => { requireDevServer(entry); return entry.state.state === 'RUNNING' ? persistExtra(entry, extra) : setState(entry, 'RUNNING', extra); };

  /** The device of a session that runs from the dev server, and whether its app must go packaged. */
  async function takeLiveDevice(entry, intent, signal) {
    // Live Reload compiles the dev server's address into the app, so the device must be known before the build.
    const liveTarget = !entry.install ? await takeDevice(entry, intent, signal) : null;
    if (!liveTarget) return { liveTarget, packaged: false };
    prepareControl(entry.id, intent.platform, liveTarget.id);
    // A phone where the app needs a secure address (an earlier session said so) runs it packaged: its own origin is secure, and the Runner only observes it.
    const packaged = isPhysicalIos(liveTarget.id) && await isPackagedPhone(root, intent.repositoryId, liveTarget.id).catch(() => false);
    if (packaged) await runnerNote(entry, 'info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
    return { liveTarget, packaged };
  }

  /** The device to install on, ready; undefined when the build is all there is to deliver. */
  async function targetFor({ entry, intent, signal, liveTarget }, receipt) {
    const installable = ['apk', 'app'].includes(receipt.kind) && receipt.appId;
    const targets = installable ? await devices.listTargets(intent.platform).catch(() => []) : [];
    if (entry.install) {
      requireCondition(installable, 'INSTALL_FILE_UNSUPPORTED');
      requireCondition(targets.length, 'INSTALL_NO_DEVICE');
    }
    if (!installable || !targets.length) return undefined;
    await phase(entry, 'PHASE_DEVICE', isPhysicalIos(intent.device) ? 'Conectando ao iPhone.'
      : intent.platform === 'ios' ? 'Preparando o simulador (liga o aparelho virtual se estiver desligado).'
        : 'Preparando o aparelho Android (liga o emulador se estiver desligado).');
    const target = liveTarget ?? await takeDevice(entry, intent, signal);
    if (entry.install) assertInstallable(await packageReader(receipt.file), await devices.deviceFacts(intent.platform, target.id));
    else prepareControl(entry.id, intent.platform, target.id);
    return target;
  }

  /** What the session offers and watches while its app is open. */
  async function followApp(job, live, target, receipt, onLocked) {
    const { entry, intent } = job;
    entry.armReachWarning?.();
    const close = () => devices.terminateApp(intent.platform, target.id, receipt.appId);
    // Live Reload: after the server restarts, the app closes and opens again to load it (nothing is installed again).
    if (live) entry.reloadApp = async () => {
      await close();
      await devices.launchApp(intent.platform, target.id, receipt.appId, { signal: entry.controller.signal, androidUser: intent.androidUser, onLocked });
    };
    await followConsole(entry, intent, target, receipt);
    // A Live Reload app loads from this Mac and dies with the session; a Branch app is self-contained and stays open on the device.
    entry.process = { stop: async () => { if (live) await close(); return entry.devServer?.stop() ?? { status: 'STOPPED' }; } };
  }

  /** What the session shows of the open app: the device, its process and the addresses it uses. */
  async function openedFacts({ entry, intent }, server, target, launched) {
    const os = await devices.osVersion?.(intent.platform, target.id);
    return { readiness: 'APP_LAUNCHED', appReady: 'UNVERIFIED', appStatus: 'OPEN',
      device: { id: target.id, name: target.name, ...(os ? { os } : {}), ...(launched.profile ? { profile: launched.profile } : {}) }, pid: launched.pid,
      ...(server ? { live: 'ACTIVE', serverUrl: server.serverUrl, port: server.port, ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}),
        ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) } : {}) };
  }

  /** Build, install and open the app for the address the device reaches the Mac at; it runs again when that address changes. The artifact is kept after the session, and a pid is the proof the app opened. */
  async function buildAndLaunch(job, live) {
    const { entry, intent, signal } = job;
    const receipt = await buildApp(job, live);
    if (!job.serverReady) await phase(entry, 'PHASE_SERVER', 'Aguardando o servidor do app ficar pronto.');
    const server = live && await live.serving;
    entry.state = { ...entry.state, artifact: { file: receipt.file, kind: receipt.kind, sha256: receipt.sha256, bytes: receipt.bytes, appId: receipt.appId, signature: receipt.signature.status } };
    await persist(entry);
    requireDevServer(entry);
    const target = await targetFor(job, receipt);
    if (!target) {
      await setState(entry, 'RUNNING', { readiness: 'ARTIFACT_READY', appReady: 'UNVERIFIED' });
      return sessionOf(entry);
    }
    const onLocked = once(() => phase(entry, 'DEVICE_LOCKED', `${target.name} está bloqueado. Desbloqueie a tela: o app abre assim que desbloquear.`, 'warn'));
    if (entry.install) {
      await settle(entry, await installToKeep(job, target, receipt, onLocked));
      return sessionOf(entry);
    }
    const launched = await openForSession(job, target, receipt, onLocked);
    await endPhase(entry);
    await followApp(job, live, target, receipt, onLocked);
    const screen = await ownedPath(root, `artifacts/${entry.id}/screen.png`);
    await awaitFirstScreen(job);
    if ((await devices.stillRunning(intent.platform, target.id, receipt.appId)) === false && (await present(intent.platform, target.id)) !== false) throw new RunnerError('APP_CRASHED', { cause: await devices.crashCause?.(intent.platform, target.id, receipt.appId) });
    await settle(entry, await openedFacts(job, server, target, launched));
    // The app is open now; whether its screen rendered is checked afterwards and reported when it did not. A capture that fails never fails the session.
    entry.screenCheck = checkScreen(entry, intent, target, screen, signal).catch(() => {});
    // Closing the app or unplugging the device is the person's: the session says so with what the device reports and closes nothing.
    entry.appMonitor?.stop();
    if (devices.appStatus) entry.appMonitor = monitorApp({ probe: () => devices.appStatus(intent.platform, target.id, receipt.appId),
      active: () => isRunning(entry.state) && !entry.stopRequested, intervalMs: appMonitorMs, onChange: status => reportAppStatus(entry, status) });
    return sessionOf(entry);
  }

  async function runNative(entry, intent, { runProfile, ...context }) {
    const signal = entry.controller.signal;
    requireCondition(!entry.linked.length || !entry.install, 'INSTALL_LINKS_UNSUPPORTED');
    const webProfile = entry.deviceBoot && serverBeforeDevice(entry, intent) ? await hostProfile(intent, context) : null;
    const early = webProfile ? await startHostServer(entry, intent, webProfile, context) : undefined;
    const { liveTarget, packaged } = await takeLiveDevice(entry, intent, signal);
    trackInputs({ entry, intent, context, runProfile, liveTarget });
    const usesServer = Boolean(liveTarget) && !packaged;
    if (usesServer) entry.liveDevice = liveTarget.id;
    const live = usesServer ? await startNativeLiveReload(entry, intent, liveTarget, context, early) : null;
    const observed = !live && !entry.install && (await devices.listTargets(intent.platform).catch(() => [])).length
      ? await startBranchObserver(entry, intent, await takeDevice(entry, intent, signal), context) : null;
    // The server keeps starting while the app builds; the build stops if the server cannot start, and the install waits for the server.
    const buildAbort = new AbortController();
    const job = { entry, intent, context, runProfile, signal, liveTarget, live, observed, buildAbort, buildSignal: AbortSignal.any([signal, buildAbort.signal]), serverReady: !live };
    live?.serving.then(launched => { job.serverReady = true; entry.devServer = launched; failOnExit(entry, launched); }, error => buildAbort.abort(error));
    const launch = address => buildAndLaunch(job, address);
    const started = await launch(live);
    // An emulator restarts from the same virtual device with a window, without one, or after the person closed its window; the app opens again each time.
    if (entry.state.device?.id?.startsWith('emulator-')) entry.avd = await Promise.resolve(devices.deviceIdentity?.(intent.platform, entry.state.device.id)).catch(() => undefined);
    enableRecovery(job, launch);
    return started;
  }

  return { runNative };
}
