import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { errorMessages } from '../../../../shared/domain/error-messages.mjs';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors.mjs';
import { once } from '../../../../shared/domain/once.mjs';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { nativeBuildKey } from '../../../build/infrastructure/artifacts/build-cache.mjs';
import { nativeInputsDigest, xcodeToolchain } from '../../../build/infrastructure/artifacts/native-inputs.mjs';
import { androidToolchain } from '../../../build/infrastructure/gradle-project.mjs';
import { embedObserver } from '../../../build/infrastructure/native/branch-observer.mjs';
import { hostKey, watchDeviceHost } from '../../../device-route/infrastructure/device-host.mjs';
import { monitorApp } from '../../../devices/infrastructure/app-monitor.mjs';
import { isPhysicalIos } from '../../../devices/infrastructure/ios/devicectl.mjs';
import { buildSigningTeam } from '../../../devices/infrastructure/ios/signing-team.mjs';
import { assertInstallable } from '../../../installs/domain/install-compat.mjs';
import { openWarning } from '../../../installs/domain/install-operation.mjs';
import { forgetInstalledBuild, installedBuild, installedStamp } from '../../../installs/infrastructure/installed-apps.mjs';
import { isPackagedPhone } from '../../../installs/infrastructure/packaged-phones.mjs';
import { getSettings } from '../../../settings/infrastructure/settings.mjs';
import { LIVE_RELOAD_CODES } from '../../../source/domain/live-reload.mjs';
import { pointAppAtDevServer } from '../../../source/infrastructure/live-reload.mjs';
import { failureMessage } from '../../domain/failure-message.mjs';
import { expandedSteps, serverBeforeDevice } from './dev-server.mjs';
import { remoteRequests } from './device-routes.mjs';

const FIRST_SCREEN_POLL_MS = 100;

const DEVICE_RESTARTS = {
  window: { start: 'Reiniciando o emulador com janela; o app é instalado de novo.', done: 'O emulador abriu com janela e o app voltou.' },
  headless: { start: 'Reiniciando o emulador sem janela; o app abre de novo.', done: 'O emulador voltou sem janela e o app abriu de novo.' },
  revive: { start: 'Ligando o aparelho de novo; o app abre de novo.', done: 'O aparelho ligou de novo e o app abriu.' },
};

/** Android and iPhone: build, install, open and follow the app. */
export function createNativeRun({ appMonitorMs, artifactCollector, buildCache, checkScreen, closeControl, deviceBack, deviceHost, devices, emulatorDns, endPhase, failOnExit, firstScreenMs, hostProfile, installOptions, nativeBuilder, networkPollMs, networkRecheckMs, noteInstall, notePage, observeApp, packageReader, persist, persistExtra, phase, prepareControl, recordObserved, reportAppStatus, restartDevServer, root, routeKnown, runnerNote, setState, startBranchObserver, startHostServer, startNativeLiveReload, stop, takeDevice, watchLateFirstScreen }) {
  // Build → artifact (kept after the session) → device install/launch with a pid as proof.
  async function runNative(entry, intent, { runProfile, ...context }) {
    const { workspace, node, env: profileEnv } = context;
    const signal = entry.controller.signal;
    // Live Reload compiles the dev server's address into the app, so the device must be known before the build.
    requireCondition(!entry.linked.length || !entry.install, 'INSTALL_LINKS_UNSUPPORTED');
    const webProfile = entry.deviceBoot && serverBeforeDevice(entry, intent) ? await hostProfile(intent, context) : null;
    const early = webProfile ? await startHostServer(entry, intent, webProfile, context) : undefined;
    let liveTarget = !entry.install ? await takeDevice(entry, intent, signal) : null;
    if (liveTarget) prepareControl(entry.id, intent.platform, liveTarget.id);
    // A phone where the app needs a secure address (an earlier session said so) runs it packaged: its own origin is secure, and the Runner only observes it.
    const packaged = Boolean(liveTarget) && isPhysicalIos(liveTarget.id) && await isPackagedPhone(root, intent.repositoryId, liveTarget.id).catch(() => false);
    if (packaged) await runnerNote(entry, 'info', 'APP_NEEDS_SECURE_ORIGIN', errorMessages.APP_NEEDS_SECURE_ORIGIN);
    const inputs = {};
    // Equality of the native compile is proven from the native project, not from the code's version, only for Live Reload: a packaged app also carries the web bundle.
    entry.nativeInputsFor = live => inputs[live] ??= nativeInputsDigest({ work: workspace, platform: intent.platform, live, version: entry.state.planDigest,
      steps: runProfile ?? null, env: profileEnv, volatileEnv: ['MR_SESSION_ID', 'CI_BUILD_ID', 'MR_GIT_SHA', 'CI_GIT_COMMIT_SHA', 'MR_GIT_REF', 'CI_GIT_REF'],
      extra: { stage: intent.stage, variant: intent.variant ?? '', flavors: context.repository?.manifest?.platforms?.android?.flavorByStage ?? {}, physical: isPhysicalIos(liveTarget?.id ?? intent.device) },
      toolchain: intent.platform === 'ios' ? xcodeToolchain : () => androidToolchain(workspace, profileEnv) });
    if (liveTarget && !packaged) entry.liveDevice = liveTarget.id;
    const live = liveTarget && !packaged ? await startNativeLiveReload(entry, intent, liveTarget, context, early) : null;
    const observed = !live && !entry.install && (await devices.listTargets(intent.platform).catch(() => [])).length
      ? await startBranchObserver(entry, intent, await takeDevice(entry, intent, signal), context) : null;
    // The server keeps starting while the app builds; the build stops if the server cannot start, and the install waits for the server.
    const buildAbort = new AbortController();
    const buildSignal = AbortSignal.any([signal, buildAbort.signal]);
    let serverReady = !live;
    live?.serving.then(launched => { serverReady = true; entry.devServer = launched; failOnExit(entry, launched); }, error => buildAbort.abort(error));
    // Build, install and open the app for the address the device reaches the Mac at; it runs again when that address changes.
    const requireDevServer = () => requireCondition(!entry.devServerExited, 'MFE_PROCESS_EXITED');
    const settle = extra => { requireDevServer(); return entry.state.state === 'RUNNING' ? persistExtra(entry, extra) : setState(entry, 'RUNNING', extra); };
    const buildAndLaunch = async live => {
      const since = Date.now();
      const inputs = await entry.nativeInputsFor(Boolean(live));
      const buildKey = nativeBuildKey({ inputs: inputs.digest, liveAddress: live?.address ?? observed?.address });
      const scope = [intent.repositoryId, intent.platform, intent.stage, intent.variant ?? ''].join('|');
      const liveToken = live?.token ?? observed?.token;
      // Two sessions that want the same binary compile it once: the second waits, then finds it recorded.
      const building = buildCache.exclusive(buildKey, buildSignal, async () => {
        // The server.url compiled into the app carries the session token: a recorded build with another token would open a dead address.
        const reused = await buildCache.find(buildKey, { liveToken });
        if (reused) {
          await phase(entry, 'PHASE_BUILD_REUSED', inputs.byNative ? `App nativo igual ao da sessão anterior: reaproveitado (${path.basename(reused.receipt.file)}).`
            : `Reaproveitando ${path.basename(reused.receipt.file)} (mesma versão do código, variáveis e passos da última vez).`);
          return reused.receipt;
        }
        const changed = inputs.byNative && await buildCache.hasScope(scope);
        await phase(entry, 'PHASE_BUILD', `${changed ? 'O código nativo mudou: gerando' : 'Gerando'} o app ${intent.platform === 'ios' ? 'do iPhone' : 'do Android'}${intent.variant ? ` (${intent.variant})` : ''}. A primeira vez demora mais, porque baixa as dependências.`);
        const built = await nativeBuilder({ sessionRoot: entry.root, sessionId: entry.id, work: workspace, platform: intent.platform, stage: intent.stage,
          flavorByStage: context.repository?.manifest?.platforms?.android?.flavorByStage ?? {},
          profile: runProfile && { ...runProfile, steps: expandedSteps(runProfile, profileEnv) }, nodePath: node.nodePath, npmCliPath: node.npmCliPath, env: profileEnv, signal: buildSignal,
          physicalDevice: isPhysicalIos(liveTarget?.id ?? intent.device), signingTeam: async () => buildSigningTeam((await getSettings(root)).iosSigningTeam ?? undefined), localSource: context.repository?.checkoutPath,
          ...(live || observed ? { beforeCompile: async () => {
            await (live ? pointAppAtDevServer({ work: workspace, platform: intent.platform, url: live.url }) : embedObserver({ work: workspace, platform: intent.platform, url: observed.url }));
            await phase(entry, 'PHASE_APP_OBSERVE', 'Console, rede e inspetor ligados só nesta sessão (o seu projeto não muda).').catch(() => {});
          } } : {}) });
        buildSignal.throwIfAborted();
        // Automatic toolchain repairs are part of the session proof (code, step and action only).
        if (built?.repairs?.length) { entry.state = { ...entry.state, nativeRepairs: built.repairs }; await persist(entry); }
        await phase(entry, 'PHASE_ARTIFACT', 'Guardando o app gerado.');
        const collected = await artifactCollector({ root, sessionId: entry.id, work: workspace, platform: intent.platform, since,
          prefer: intent.platform === 'android' ? '.apk' : '.app', variant: built?.variant,
          provenance: { repositoryId: intent.repositoryId, commitSha: entry.state.commitSha, planDigest: entry.state.planDigest, stage: intent.stage, variant: intent.variant } });
        await buildCache.save(buildKey, collected, liveToken, scope);
        return collected;
      });
      // A build stopped because the server could not start says why the server could not, not that it was stopped.
      const receipt = await building.catch(async error => { if (buildAbort.signal.aborted && !signal.aborted) await live.serving; throw error; });
      if (!serverReady) await phase(entry, 'PHASE_SERVER', 'Aguardando o servidor do app ficar pronto.');
      const server = live && await live.serving;
      const artifact = { file: receipt.file, kind: receipt.kind, sha256: receipt.sha256, bytes: receipt.bytes, appId: receipt.appId, signature: receipt.signature.status };
      entry.state = { ...entry.state, artifact };
      await persist(entry);
      requireDevServer();
      const installable = ['apk', 'app'].includes(receipt.kind) && receipt.appId;
      const targets = installable ? await devices.listTargets(intent.platform).catch(() => []) : [];
      if (entry.install) {
        requireCondition(installable, 'INSTALL_FILE_UNSUPPORTED');
        requireCondition(targets.length, 'INSTALL_NO_DEVICE');
      }
      if (!installable || !targets.length) {
        await setState(entry, 'RUNNING', { readiness: 'ARTIFACT_READY', appReady: 'UNVERIFIED' });
        return { ...entry.state, stop: () => stop(entry.id) };
      }
      await phase(entry, 'PHASE_DEVICE', isPhysicalIos(intent.device) ? 'Conectando ao iPhone.'
        : intent.platform === 'ios' ? 'Preparando o simulador (liga o aparelho virtual se estiver desligado).'
          : 'Preparando o aparelho Android (liga o emulador se estiver desligado).');
      const target = liveTarget ?? await takeDevice(entry, intent, signal);
      if (!entry.install) prepareControl(entry.id, intent.platform, target.id);
      if (entry.install) assertInstallable(await packageReader(receipt.file), await devices.deviceFacts(intent.platform, target.id));
      const onLocked = once(() => phase(entry, 'DEVICE_LOCKED', `${target.name} está bloqueado. Desbloqueie a tela: o app abre assim que desbloquear.`, 'warn'));
      if (entry.install) {
        await phase(entry, 'PHASE_INSTALL', `Instalando ${receipt.appId} em ${target.name}.`);
        await noteInstall(entry, intent, target, receipt, await devices.installApp(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked)));
        await phase(entry, 'PHASE_VALIDATE', `Abrindo ${receipt.appId} para conferir.`);
        let crash;
        const warning = await devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked }).then(() => undefined, error => { crash = error?.details?.cause; return signal.aborted ? 'INSTALL_OPEN_CANCELLED' : openWarning(error?.code); });
        await endPhase(entry);
        if (warning === 'INSTALL_OPENED_AND_CLOSED') await phase(entry, warning, crash ? `O app abriu e fechou logo em seguida. Causa: ${crash}` : 'O app abriu e fechou logo em seguida, e o aparelho não registrou a causa.', 'warn');
        const os = await devices.osVersion?.(intent.platform, target.id);
        await settle({ installed: { at: new Date().toISOString(), appId: receipt.appId, sha256: receipt.sha256, device: { id: target.id, name: target.name, ...(os ? { os } : {}) }, ...(warning ? { warning } : {}) } });
        return { ...entry.state, stop: () => stop(entry.id) };
      }
      // The same build the Runner put there, still the last install the device knows (its own record of the install matches), and still there: nothing to send, only open it.
      // A device that keeps no such record (the Simulator, an iPhone) cannot prove nobody installed another build since, so it installs again.
      const stamp = receipt.sha256 ? await devices.installStamp?.(intent.platform, target.id, receipt.appId) : undefined;
      const onDevice = Boolean(stamp) && await installedBuild(root, target.id, receipt.appId, intent.androidUser) === receipt.sha256
        && await installedStamp(root, target.id, receipt.appId, intent.androidUser) === stamp
        && await devices.appInstalled?.(intent.platform, target.id, receipt.appId, { androidUser: intent.androidUser }) === true;
      let launched;
      if (onDevice) {
        await phase(entry, 'PHASE_INSTALL', `${receipt.appId} já está em ${target.name} com este mesmo app: só abrindo.`);
        launched = await devices.launchApp(intent.platform, target.id, receipt.appId, { signal, androidUser: intent.androidUser, onLocked });
      } else {
        await phase(entry, 'PHASE_INSTALL', `Instalando e abrindo ${receipt.appId} em ${target.name}.`);
        launched = await devices.installAndLaunch(intent.platform, target.id, receipt.file, receipt.appId, installOptions(entry, target, signal, intent, onLocked));
        await noteInstall(entry, intent, target, receipt, launched);
        // Only the Install screen leaves an app that works without the Runner: a Branch or Develop app goes when its session stops.
        if (!entry.install) entry.installedForSession = { platform: intent.platform, device: target.id, name: target.name, appId: receipt.appId, user: intent.androidUser };
      }
      await endPhase(entry);
      entry.armReachWarning?.();
      // Live Reload: after the server restarts, the app closes and opens again to load it (nothing is installed again).
      if (live) entry.reloadApp = async () => {
        await devices.terminateApp(intent.platform, target.id, receipt.appId);
        await devices.launchApp(intent.platform, target.id, receipt.appId, { signal: entry.controller.signal, androidUser: intent.androidUser, onLocked });
      };
      await entry.appObserver?.stop().catch(() => {});
      // The app's console and network go to the session logs for as long as it runs, on every platform (one collector, three transports).
      // A name denied before is routed from the page's first moment, so the app loads it at once.
      void routeKnown(entry, intent.platform, target.id).catch(() => {});
      entry.appObserver = observeApp({ platform: intent.platform, device: target.id, appId: receipt.appId, signal: entry.controller.signal,
        onPage: attached => { notePage(entry, attached, () => devices.stillRunning(intent.platform, target.id, receipt.appId)); for (const watcher of entry.pageWatchers ?? []) watcher(attached); },
        record: events => { void recordObserved(entry.id, events).catch(() => {}); },
        log: message => {
          if (entry.state.appInspector) entry.state = { ...entry.state, appInspector: undefined };
          void phase(entry, 'PHASE_APP_OBSERVE', message).catch(() => {});
        },
        onUnavailable: async reason => {
          const say = (code, message, severity) => phase(entry, code, message, severity).catch(() => {});
          // With Live Reload the route already records the app's console and network: the inspector only adds detail, and nothing is asked of the device.
          const viaRoute = Boolean(entry.liveProxy);
          if (reason === 'no-page') await say('APP_INSPECTOR_WAITING', viaRoute && entry.liveProxy.requests() === 0
            ? 'O app abriu no iPhone, mas a tela dele ainda não carregou: o iPhone ainda não alcançou o Mac. O Runner continua tentando e registra o console e a rede assim que carregar.'
            : 'O app abriu no iPhone, mas a tela dele ainda não carregou. O Runner continua tentando e registra o console e a rede assim que carregar.', 'info');
          else if (viaRoute) return;
          else if (reason === 'not-debuggable') await say('APP_WEBVIEW_NOT_DEBUGGABLE', 'O app está aberto, mas a tela dele não aceita depuração: o console e a rede dele não são registrados.', 'warn');
          else if (reason === 'no-app' && (await devices.stillRunning(intent.platform, target.id, receipt.appId).catch(() => false))) {
            entry.state = { ...entry.state, appInspector: 'NOT_LISTED' };
            await say('APP_INSPECTOR_NOT_LISTED', 'O iPhone não listou este app para leitura do console e da rede. Se o Inspetor Web estiver desligado, ligue em Ajustes → Apps → Safari → Avançado; o registro começa sozinho assim que o app aparecer.', 'warn');
          } else if (reason === 'cable') await say('APP_INSPECTOR_NEEDS_CABLE', 'O console e a rede deste app chegam pelo Runner. Para ver Elementos e Fontes do inspetor, conecte o iPhone ao Mac com cabo USB: eles aparecem sozinhos assim que conectar.', 'warn');
          else if (reason === 'no-app') await say('APP_INSPECTOR_WAITING', 'O app não está aberto no iPhone: o console e a rede dele são registrados assim que abrir.', 'info');
          else await say('APP_INSPECTOR_UNREACHABLE', 'Não foi possível abrir a conexão do Mac com o Inspetor Web do iPhone. O Runner continua tentando: confira se o iPhone está desbloqueado e conectado ao Mac.', 'warn');
        } });
      // A Live Reload app loads from this Mac and dies with the session; a Branch app is self-contained and stays open on the device.
      entry.process = { stop: async () => { if (live) await devices.terminateApp(intent.platform, target.id, receipt.appId); return entry.devServer?.stop() ?? { status: 'STOPPED' }; } };
      const screen = await ownedPath(root, `artifacts/${entry.id}/screen.png`);
      // No screenshot exists on a physical device: the WebView reaching the dev server through the session's route is the proof.
      if (entry.liveProxy && !entry.liveProxy.requests()) {
        await phase(entry, 'PHASE_FIRST_REQUEST', 'Aguardando o app abrir a primeira tela (até 1 minuto).');
        for (const end = Date.now() + firstScreenMs; !entry.liveProxy.requests() && Date.now() < end;) await delay(FIRST_SCREEN_POLL_MS, undefined, { signal });
        await endPhase(entry);
        // Never silent: the app did not ask for its first screen, and the last thing it said is the likeliest reason.
        if (!entry.liveProxy.requests()) {
          await persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.noFirstScreen });
          watchLateFirstScreen(entry, Date.now());
        }
        if (!entry.liveProxy.requests()) await phase(entry, 'APP_FIRST_SCREEN_TIMEOUT', `O app não abriu a primeira tela em 1 minuto.${entry.lastConsoleError ? ` Último erro do console: ${entry.lastConsoleError}` : ' O console do app não registrou erro.'}`, 'warn');
      }
      if ((await devices.stillRunning(intent.platform, target.id, receipt.appId)) === false) throw new RunnerError('APP_CRASHED', { cause: await devices.crashCause?.(intent.platform, target.id, receipt.appId) });
      const os = await devices.osVersion?.(intent.platform, target.id);
      await settle({ readiness: 'APP_LAUNCHED', appReady: 'UNVERIFIED', appStatus: 'OPEN',
        device: { id: target.id, name: target.name, ...(os ? { os } : {}), ...(launched.profile ? { profile: launched.profile } : {}) }, pid: launched.pid,
        ...(live ? { live: 'ACTIVE', serverUrl: server.serverUrl, port: server.port, ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}),
          ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) } : {}) });
      // The app is open now; whether its screen rendered is checked afterwards and reported when it did not. A capture that fails never fails the session.
      entry.screenCheck = checkScreen(entry, intent, target, screen, signal).catch(() => {});
      // Closing the app or unplugging the device is the person's: the session says so with what the device reports and closes nothing.
      entry.appMonitor?.stop();
      if (devices.appStatus) entry.appMonitor = monitorApp({ probe: () => devices.appStatus(intent.platform, target.id, receipt.appId),
        active: () => ['RUNNING', 'APP_READY'].includes(entry.state.state) && !entry.stopRequested, intervalMs: appMonitorMs, onChange: status => reportAppStatus(entry, status) });
      return { ...entry.state, stop: () => stop(entry.id) };
    };
    const started = await buildAndLaunch(live);
    // An emulator restarts from the same virtual device with a window, without one, or after the person closed its window; the app opens again each time.
    if (entry.state.device?.id?.startsWith('emulator-')) entry.avd = await Promise.resolve(devices.deviceIdentity?.(intent.platform, entry.state.device.id)).catch(() => undefined);
    // Every way of bringing the device back ends the same way as a device that answers again: the routes go to the device it is now, the control starts over and the window is told.
    const deviceReturned = async () => {
      for (const port of entry.reversed?.keys() ?? []) entry.reversed.set(port, entry.state.device.id);
      await deviceBack(entry);
    };
    entry.restartEmulator = async mode => {
      const say = DEVICE_RESTARTS[mode];
      entry.recovering = true;
      try {
        await phase(entry, 'DEVICE_REOPEN', say.start);
        entry.appMonitor?.stop();
        await closeControl(entry);
        const options = { signal, dnsServers: await emulatorDns(intent) };
        const restarted = intent.platform === 'ios' ? await devices.ensureTarget('ios', entry.state.device.id, options)
          : mode === 'window' ? await devices.reopenEmulatorWithWindow(entry.state.device.id, options) : await devices.restartEmulator(entry.state.device.id, { ...options, avd: entry.avd, window: false });
        if (liveTarget) liveTarget = restarted;
        await buildAndLaunch(live);
        await deviceReturned();
        await phase(entry, 'DEVICE_REOPEN', say.done);
      } finally { entry.recovering = false; }
    };
    // Starts the app from nothing on the device: the build of the session goes on again clean (what the device had is removed first) and opens, which is the same on Android, the Simulator and an iPhone.
    // The app leaves and comes back on purpose, so the monitor that reports a closed app waits until it is open again.
    entry.startOver = async () => {
      entry.recovering = true;
      try {
        entry.appMonitor?.stop();
        await forgetInstalledBuild(root, entry.state.device.id, entry.state.artifact.appId, intent.androidUser);
        await phase(entry, 'APP_START_OVER', 'Começando do zero: o app sai do aparelho e o desta sessão é instalado de novo.');
        entry.keptOnDevice = undefined;
        await buildAndLaunch(live);
        await deviceReturned();
        const kept = entry.keptOnDevice;
        await phase(entry, 'APP_START_OVER', kept ? 'O app foi instalado por cima e abriu: você não permitiu apagar o que já estava no aparelho, e os dados dele ficaram.' : 'O app foi instalado de novo e abriu.');
        return { kept: kept ?? false };
      } finally { entry.recovering = false; }
    };
    if ((live || observed) && entry.rebindRoutes) entry.stopHostWatch = watchDeviceHost({ choose: deviceHost, current: entry.hostChoice, pollMs: networkPollMs, recheckMs: networkRecheckMs,
      isBusy: () => entry.recovering || !['RUNNING', 'APP_READY'].includes(entry.state.state),
      onLost: () => entry.noteReach('info', 'DEVICE_HOST_LOST', errorMessages.DEVICE_HOST_LOST),
      onChange: async (next, { wasLost }) => {
        if (entry.stopRequested) return;
        entry.recovering = true;
        try {
          await phase(entry, 'NETWORK_CHANGED', 'A rede do computador mudou; ajustando o app para o novo endereço.');
          const moved = hostKey(next) !== hostKey(entry.hostChoice);
          const fresh = await entry.rebindRoutes(next);
          // The linked projects' addresses are served by this app's server: it starts again with the bridges' new address (same port).
          if (live && entry.remoteProxies?.length) {
            await phase(entry, 'NETWORK_CHANGED', 'Reiniciando o servidor do app com o novo endereço dos projetos ligados.');
            const launched = await restartDevServer(entry, async () => {});
            fresh.serving = Promise.resolve(launched);
          }
          if (!live) Object.assign(observed, fresh);
          if (moved || wasLost) await buildAndLaunch(live && { ...live, ...fresh });
          await phase(entry, 'NETWORK_CHANGED', 'O app já usa o novo endereço do computador.');
        } catch (error) {
          await entry.noteReach('warn', 'DEVICE_HOST_RECOVERY_FAILED', `O Runner não conseguiu ajustar o app ao novo endereço do computador: ${failureMessage(error)}`);
        } finally { entry.recovering = false; }
      } });
    return started;
  }

  return { runNative };
}
