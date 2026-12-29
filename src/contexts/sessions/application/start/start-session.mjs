import { nativeDevices } from '../../../devices/infrastructure/inventory/list/devices.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { inside } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { detectSystemProxy } from '../../../../shared/network/system-proxy.mjs';
import { reserveLoopbackPort } from '../../../../shared/process/ports/ports.mjs';
import { startWebServer } from '../../../build/infrastructure/web-server/process/start-web-server.mjs';
import { createBuildCache } from '../../../build/infrastructure/artifacts/build-cache.mjs';
import { collectArtifact } from '../../../build/infrastructure/artifacts/collect.mjs';
import { runNativeBuild } from '../../../build/infrastructure/native/compile/build/native-build.mjs';
import { readInstallable } from '../../../build/infrastructure/native/capacitor/package-info.mjs';
import { chooseDeviceHost } from '../../../device-route/infrastructure/host/device-host.mjs';
import { ipv6NameResolves } from '../../../device-route/infrastructure/host/ipv6-name.mjs';
import { startDnsFallback } from '../../../device-route/infrastructure/dns/dns-fallback.mjs';
import { startHostRoute } from '../../../device-route/infrastructure/host/host-route.mjs';
import { startShareProxy } from '../../../device-route/infrastructure/sharing/proxy/share-proxy.mjs';
import { startAppObserver } from '../../../observation/infrastructure/capture/collection/collector/app-observer.mjs';
import { startControl } from '../../../observation/infrastructure/logs/console/control.mjs';
import { listRepositories } from '../../../projects/application/registration/catalog.mjs';
import { resolveRunProfile } from '../../../projects/application/execution/run-profile.mjs';
import { resolveConfiguration } from '../../../projects/application/configuration/document/configuration.mjs';
import { loadConfigurationContract } from '../../../projects/infrastructure/contracts/config-contracts.mjs';
import { dependencyKey } from '../../../source/infrastructure/dependencies/key/dependency-key.mjs';
import { ensureDependencies } from '../../../source/infrastructure/dependencies/cache/deps-cache.mjs';
import { inspectGitSource } from '../../../source/infrastructure/git/sources/git-sources.mjs';
import { stageGitSource } from '../../../source/infrastructure/git/sources/git-stage.mjs';
import { readUserNpmrc, resolveRegistryUrl } from '../../../source/infrastructure/dependencies/registry/registry.mjs';
import { installNodeRuntime } from '../../../toolchain/infrastructure/node/download/node-install.mjs';
import { resolveNode } from '../../../toolchain/infrastructure/node/resolve/resolve-node.mjs';
import { processesGone } from '../../infrastructure/session-processes.mjs';
import { planSession } from './plan-session.mjs';
import { fixedPortConflict } from '../stop/port-conflict.mjs';
import { acceptedIntent, createEntry, createSessionFolder, followCancel } from '../run/lifecycle/run/session-entry.mjs';
import { materializeConfig, validatePlan } from '../run/lifecycle/journal/session-proof.mjs';
import { createSessionViews } from '../run/lifecycle/run/session-views.mjs';
import { createJournal } from '../run/lifecycle/journal/journal.mjs';
import { createHostRouting } from '../run/routing/host/host-routing.mjs';
import { createSessionDevices } from '../run/device/session-devices.mjs';
import { createSessionApp } from '../run/app/session/session-app.mjs';
import { createAppWatch } from '../run/app/watch/app-watch.mjs';
import { createDeviceAway } from '../run/device/device-away.mjs';
import { createDeviceReach } from '../run/routing/device/device-reach.mjs';
import { createRecorder } from '../run/app/console/recorder.mjs';
import { createDeviceRoutes } from '../run/routing/device/device-routes.mjs';
import { createTeardown } from '../run/lifecycle/end/teardown.mjs';
import { createSourceSync } from '../run/source/source-sync.mjs';
import { createDevServer } from '../run/web/dev-server.mjs';
import { createHostServer } from '../run/web/host-server.mjs';
import { createLinkedProjects } from '../run/web/linked-projects.mjs';
import { createBranchObserver } from '../run/app/build/branch-observer.mjs';
import { createLiveReloadRoute } from '../run/routing/host/live-reload-route.mjs';
import { createNativeRun } from '../run/app/build/native-run.mjs';
import { createSessionRun } from '../run/lifecycle/run/session-run.mjs';
import { createDeviceWindow } from '../run/device/device-window.mjs';

/**
 * Per-core coordinator. A caller supplies a previously displayed planDigest;
 * the trusted planner must independently prove READY (it may answer from the plan the screen just showed).
 * A READY plan is rechecked before any workspace or session is created, and again after the variables from what Start itself read (commit, dependencies, variables).
 */
export function createSessionCoordinator({
  root = dataDir, env = process.env, secretBridge,
  planner = planSession, catalog = listRepositories, inspectSource = inspectGitSource,
  stageSource = stageGitSource, runtimeResolver = resolveNode, nodeInstaller = installNodeRuntime, observeApp = startAppObserver,
  fingerprintDependencies = dependencyKey, installDependencies = ensureDependencies,
  contractLoader = id => loadConfigurationContract(id, root), configurationResolver = resolveConfiguration,
  materializer = materializeConfig, runProfileResolver = resolveRunProfile,
  npmrcReader = readUserNpmrc, registryResolver = resolveRegistryUrl,
  reservePort = reserveLoopbackPort, portConflict = fixedPortConflict, adapter = startWebServer,
  nativeBuilder = runNativeBuild, artifactCollector = collectArtifact, deviceHost = chooseDeviceHost, inspectorAgentSource = async () => '', hostResolves = ipv6NameResolves, startDns = startDnsFallback, startRoute = startHostRoute, deviceReachMs = 60000, firstScreenMs = 60000, networkPollMs = 5000, networkRecheckMs = 15000, awayPollMs = 2000, appMonitorMs = 5000, pageStoppedMs = 8000, renderCheck = {}, routeHttpOptions = {}, shareProxy = startShareProxy, onChange = () => {}, firstScreenWatchMs = 500, firstScreenLimitMs = 4 * 60 * 1000,
  devices = nativeDevices,
  startLinked, packageReader = readInstallable, onLocation = () => {}, onStep = () => {}, confirmReplace = async () => false,
  // The device control starts preparing as soon as the device is known, while the app still builds and installs.
  prepareControl = () => {},
  // A physical iPhone's route through the relay in the agent on it (the iPhone's `adb reverse`): `(sessionId, deviceId) => Promise<{ add(port), close() }>`, failing with why the agent could not run.
  openIosReverse = undefined,
  // The device came back after it was lost: the control and the screen of the window start again by themselves.
  onDeviceBack = () => {},
} = {}) {
  const sessions = new Map();

  // A linked project starts like any session (plan, then start) unless the host lists and announces it itself.
  const launchLinked = startLinked ?? (async intent => {
    const report = await planner(intent, { root, env, secretBridge });
    validatePlan(report, intent, report.planDigest);
    const id = randomUUID();
    const ready = start(intent, { planDigest: report.planDigest, id });
    ready.catch(() => {});
    return { id, ready };
  });

  const checkRoot = () => requireCondition(path.isAbsolute(root) &&
    (path.resolve(root) === path.resolve(dataDir) || inside(path.resolve(dataDir), path.resolve(root))),
  'RUNNER_OWNERSHIP_REQUIRED');

  const buildCache = createBuildCache(root);
  const { persist, setState, persistExtra, runnerNote, phase, endPhase, stepToolCause } = createJournal({ onChange, root });
  const { routeKnown, routeUnresolved, emulatorDns, closeEmulatorDns } = createHostRouting({ devices, root, runnerNote, startDns, startRoute });
  const { present, whileConnected } = createDeviceAway({ devices, phase, awayPollMs });
  const { bootDeviceEarly, takeDevice, settleDeviceBoot, releaseDevices } = createSessionDevices({ devices, emulatorDns, persistExtra, phase, prepareControl, sessions, whileConnected });
  const { installOptions, noteInstall, removeInstalledApp } = createSessionApp({ confirmReplace, devices, phase, root, sessions });
  const { checkScreen, reportAppStatus, reverse, deviceBack, notePage, watchLateFirstScreen } = createAppWatch({ devices, firstScreenLimitMs, firstScreenWatchMs, onDeviceBack, pageStoppedMs, persistExtra, phase, renderCheck });
  const { watchDeviceReach } = createDeviceReach({ canTunnel: Boolean(openIosReverse), deviceHost, deviceReachMs, hostResolves });
  const { routed, recordObserved } = createRecorder({ launchLinked, onLocation, onStep, root, routeHttpOptions, routeUnresolved, runnerNote, sessions, stop });
  const { routeExpired, hostFor, deviceRoute, openRoutes, moveBridges, closeRoutes } = createDeviceRoutes({ deviceHost, inspectorAgentSource, openIosReverse, persistExtra, phase, reverse, routed, runnerNote, shareProxy });
  const { closeControl, release, finalizeStop, failRunning } = createTeardown({ closeRoutes, releaseDevices, removeInstalledApp, root, setState });
  const { startSourceSync } = createSourceSync();
  const { restartDevServer, failOnExit, launchDevServer } = createDevServer({ adapter, failRunning, persist, phase, portConflict, reservePort, root });
  const { hostProfile, startHostServer } = createHostServer({ launchDevServer, runProfileResolver, startSourceSync });
  const { linkProviders, relink } = createLinkedProjects({ failRunning, launchLinked, persist, persistExtra, phase, restartDevServer, root, sessions });
  const { startBranchObserver } = createBranchObserver({ buildCache, deviceRoute, hostFor, moveBridges, openRoutes, routed, runnerNote });
  const { startNativeLiveReload } = createLiveReloadRoute({ buildCache, deviceRoute, hostFor, hostProfile, moveBridges, openRoutes, routeExpired, shareProxy, startHostServer, watchDeviceReach });
  const { runNative } = createNativeRun({ appMonitorMs, artifactCollector, buildCache, checkScreen, closeControl, closeRoutes, deviceBack, devices, emulatorDns, endPhase, failOnExit, firstScreenMs, hostFor, hostProfile, present, whileConnected, installOptions, nativeBuilder, networkPollMs, networkRecheckMs, noteInstall, notePage, observeApp, packageReader, persist, persistExtra, phase, prepareControl, recordObserved, reportAppStatus, restartDevServer, root, routeKnown, runnerNote, setState, startBranchObserver, startHostServer, startNativeLiveReload, stop, takeDevice, watchLateFirstScreen });
  const { run } = createSessionRun({ bootDeviceEarly, catalog, closeRoutes, configurationResolver, contractLoader, endPhase, env, failOnExit, finalizeStop, fingerprintDependencies, inspectSource, installDependencies, launchDevServer, linkProviders, materializer, nodeInstaller, npmrcReader, persistExtra, phase, registryResolver, release, removeInstalledApp, root, runNative, runProfileResolver, runtimeResolver, secretBridge, sessions, setState, settleDeviceBoot, stageSource, startSourceSync, stepToolCause, stop });
  const { openDeviceOutside, closeDeviceOutside, startOver, restartDeviceOfSession, deviceWindow } = createDeviceWindow({ devices, sessions });

  async function start(input, { planDigest, id = randomUUID(), signal, install = false, onPhase } = {}) {
    checkRoot();
    if (env === process.env) await detectSystemProxy();
    const intent = acceptedIntent(input, { id, planDigest });
    signal?.throwIfAborted();
    const report = await planner(intent, { root, env, secretBridge, install, reuseShown: true });
    signal?.throwIfAborted();
    const proof = validatePlan(report, intent, planDigest);
    requireCondition(!sessions.has(id), 'RUNNER_BUSY');
    const entry = createEntry({ id, folder: await createSessionFolder(root, id), intent, install, planDigest, commitSha: proof.commitSha, onPhase });
    sessions.set(id, entry);
    const cancel = followCancel(entry, signal);
    // A stop asked before the start has its run waits for it: ending a session still being written down is an invalid transition.
    let opened;
    entry.opening = new Promise(resolve => { opened = resolve; });
    try {
      await persist(entry);
      await setState(entry, 'STARTING');
      entry.control = await startControl(entry, () => stop(id).catch(() => {}));
      cancel.check();
      entry.startPromise = run(entry, intent, proof).finally(async () => {
        if (['STOPPED', 'FAILED'].includes(entry.state.state)) await closeControl(entry);
      });
      opened();
      return await entry.startPromise;
    } catch (error) {
      opened();
      if (!entry.startPromise) {
        // The original error is what the user must see: cleanup failures and an invalid READY->FAILED must not replace it.
        try {
          await closeControl(entry);
          if (entry.state.state === 'STARTING') await setState(entry, 'FAILED', { reason: 'SESSION_START_FAILED' });
        } catch { /* Best effort; the session is released below either way. */ }
        finally { sessions.delete(id); entry.detach(); }
      }
      throw error;
    }
  }

  async function stop(id, { restarting = false, byYou = false } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!restarting) entry.stopAsked = true;
    if (byYou) entry.stoppedByYou = true;
    if (!restarting && !entry.stopRequested && !entry.install && !['STOPPING', 'STOPPED', 'FAILED'].includes(entry.state.state)) await phase(entry, 'SESSION_STOPPED_BY_USER', 'Sessão parada por você.').catch(() => {});
    entry.stopRequested = true;
    entry.controller.abort();
    await entry.opening;
    if (entry.startPromise) await entry.startPromise.catch(() => {});
    if (entry.switching) await entry.switching.promise.catch(() => {});
    if (entry.exitCleanup) {
      await entry.exitCleanup;
      if (entry.state.state === 'FAILED' && !entry.cleanupUncertain) return entry.state;
    }
    return finalizeStop(entry);
  }

  /** Reads the real processes of a session left uncertain; when they are gone it finishes the stop. Nothing is killed here. */
  async function verify(id) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!isUncertain(entry.state) || !await processesGone(entry.state)) return entry.state;
    entry.cleanupUncertain = true;
    return finalizeStop(entry);
  }

  /**
   * Builds the Branch and installs it on the device, with no observer, route or session left: the same build and install as a session, then the workspace goes away
   * and the app stays on the device, complete and independent of the Runner.
   */
  async function installBranch(input, options) {
    requireCondition(input?.sourceMode === 'ref' && input.platform !== 'web', 'INSTALL_BRANCH_REQUIRED');
    const started = await start(input, { ...options, install: true });
    // The app is already on the device: a failed cleanup is a warning about what is left behind, not a failed install.
    const stopped = await stop(started.id).catch(() => null);
    const installed = started.installed && !stopped ? { ...started.installed, cleanupFailed: true } : started.installed;
    return { id: started.id, installed, commitSha: started.commitSha, ...(started.appVersion ? { appVersion: started.appVersion } : {}), state: stopped?.state ?? 'STOP_FAILED' };
  }

  // App shutdown: stop every live session so no detached dev server outlives the core.
  async function stopAll() {
    const live = [...sessions.values()].filter(entry => !['STOPPED', 'FAILED'].includes(entry.state.state));
    const stopped = await Promise.allSettled(live.map(entry => stop(entry.id)));
    await closeEmulatorDns();
    return stopped;
  }

  // The browser probe runs in Electron main; only a Host dev server (HTTP_READY) can become APP_READY.
  async function markAppReady(id, { ready, errors = [], warnings = [] } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (entry.state.state !== 'RUNNING' || entry.state.readiness !== 'HTTP_READY') return { ...entry.state };
    if (ready === true) await setState(entry, 'APP_READY', { appReady: 'VERIFIED', appWarnings: warnings.slice(0, 20).map(String) });
    else {
      entry.state = { ...entry.state, appReady: 'FAILED', appReadyErrors: errors.slice(0, 5).map(String), updatedAt: new Date().toISOString() };
      await persist(entry);
    }
    return { ...entry.state };
  }

  return { start, installBranch, stop, verify, stopAll, relink, openDeviceOutside, closeDeviceOutside, restartDevice: restartDeviceOfSession, deviceWindow, startOver, markAppReady, recordObserved,
    /** Boots a device the way a session does (an emulator gets the same DNS), for the agent and the screen alike. */
    bootDevice: async (platform, device) => devices.ensureTarget(platform, device, { dnsServers: await emulatorDns({ platform }) }),
    ...createSessionViews(sessions) };
}
