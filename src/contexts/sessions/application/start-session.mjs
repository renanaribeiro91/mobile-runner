import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { isUncertain } from '../../../shared/domain/session-states.mjs';
import { isStageName } from '../../../shared/domain/stage.mjs';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { detectSystemProxy } from '../../../shared/network/system-proxy.mjs';
import { reserveLoopbackPort } from '../../../shared/process/ports.mjs';
import { startAngularMfeWeb } from '../../build/infrastructure/angular-mfe-web.mjs';
import { createBuildCache } from '../../build/infrastructure/artifacts/build-cache.mjs';
import { collectArtifact } from '../../build/infrastructure/artifacts/collect.mjs';
import { runNativeBuild } from '../../build/infrastructure/native-build.mjs';
import { readInstallable } from '../../build/infrastructure/native/package-info.mjs';
import { chooseDeviceHost, ipv6NameResolves } from '../../device-route/infrastructure/device-host.mjs';
import { startDnsFallback } from '../../device-route/infrastructure/dns-fallback.mjs';
import { startHostRoute } from '../../device-route/infrastructure/host-route.mjs';
import { startShareProxy } from '../../device-route/infrastructure/share-proxy.mjs';
import { appInstalled, appStatus, closeSimulatorWindow, crashCause, deviceFacts, deviceIdentity, emulatorAttached, emulatorHasWindow, ensureTarget, installAndLaunch, installApp, installStamp, launchApp, listTargets, openSimulatorWindow, osVersion, reopenEmulatorWithWindow, restartEmulator, reversePort, screenshot, shutdownTarget, simulatorBooted, simulatorWindowOpen, stillRunning, terminateApp, uninstallApp } from '../../devices/infrastructure/devices.mjs';
import { startAppObserver } from '../../observation/infrastructure/capture/app-observer.mjs';
import { startControl } from '../../observation/infrastructure/logs/control.mjs';
import { listRepositories, resolveRunProfile } from '../../projects/application/catalog.mjs';
import { resolveConfiguration } from '../../projects/application/configuration.mjs';
import { loadConfigurationContract } from '../../projects/infrastructure/config-contracts.mjs';
import { dependencyKey, ensureDependencies } from '../../source/infrastructure/deps-cache.mjs';
import { inspectGitSource, stageGitSource } from '../../source/infrastructure/git-sources.mjs';
import { readUserNpmrc, resolveRegistryUrl } from '../../source/infrastructure/registry.mjs';
import { installNodeRuntime, resolveNode } from '../../toolchain/infrastructure/node-runtime.mjs';
import { STOPPED_BY_YOU } from '../domain/stop-reason.constants.mjs';
import { processesGone } from '../infrastructure/session-processes.mjs';
import { planSession } from './plan-session.mjs';
import { fixedPortConflict } from './port-conflict.mjs';
import { remoteRequests } from './run/device-routes.mjs';
import { digest, materializeConfig, validatePlan } from './run/session-proof.mjs';
import { OWNER } from './session.mjs';
import { createJournal } from './run/journal.mjs';
import { createHostRouting } from './run/host-routing.mjs';
import { createSessionDevices } from './run/session-devices.mjs';
import { createSessionApp } from './run/session-app.mjs';
import { createAppWatch } from './run/app-watch.mjs';
import { createDeviceReach } from './run/device-reach.mjs';
import { createRecorder } from './run/recorder.mjs';
import { createDeviceRoutes } from './run/device-routes.mjs';
import { createTeardown } from './run/teardown.mjs';
import { createSourceSync } from './run/source-sync.mjs';
import { createDevServer } from './run/dev-server.mjs';
import { createLinkedProjects } from './run/linked-projects.mjs';
import { createBranchObserver } from './run/branch-observer.mjs';
import { createLiveReloadRoute } from './run/live-reload-route.mjs';
import { createNativeRun } from './run/native-run.mjs';
import { createSessionRun } from './run/session-run.mjs';
import { createDeviceWindow } from './run/device-window.mjs';

const sessionName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,90}$/;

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
  reservePort = reserveLoopbackPort, portConflict = fixedPortConflict, adapter = startAngularMfeWeb,
  nativeBuilder = runNativeBuild, artifactCollector = collectArtifact, deviceHost = chooseDeviceHost, inspectorAgentSource = async () => '', hostResolves = ipv6NameResolves, startDns = startDnsFallback, startRoute = startHostRoute, deviceReachMs = 60000, firstScreenMs = 60000, networkPollMs = 5000, networkRecheckMs = 15000, appMonitorMs = 5000, pageStoppedMs = 8000, renderCheck = {}, routeHttpOptions = {}, shareProxy = startShareProxy, onChange = () => {}, firstScreenWatchMs = 500,
  devices = { appInstalled, appStatus, crashCause, deviceFacts, closeSimulatorWindow, deviceIdentity, emulatorAttached, emulatorHasWindow, ensureTarget, installAndLaunch, installApp, installStamp, launchApp, listTargets, openSimulatorWindow, osVersion, reopenEmulatorWithWindow, restartEmulator, screenshot, shutdownTarget, simulatorBooted, simulatorWindowOpen, stillRunning, terminateApp, uninstallApp, reversePort },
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
  const { bootDeviceEarly, takeDevice, settleDeviceBoot, releaseDevices } = createSessionDevices({ devices, emulatorDns, phase, prepareControl, sessions });
  const { installOptions, noteInstall, removeInstalledApp } = createSessionApp({ confirmReplace, devices, phase, root, sessions });
  const { checkScreen, reportAppStatus, reverse, deviceBack, notePage, watchLateFirstScreen } = createAppWatch({ devices, firstScreenWatchMs, onDeviceBack, pageStoppedMs, persistExtra, phase, renderCheck });
  const { watchDeviceReach } = createDeviceReach({ deviceHost, deviceReachMs, hostResolves });
  const { routed, recordObserved } = createRecorder({ launchLinked, onLocation, onStep, root, routeHttpOptions, routeUnresolved, runnerNote, sessions, stop });
  const { routeExpired, hostFor, deviceRoute, openRoutes, moveBridges, closeRoutes } = createDeviceRoutes({ deviceHost, inspectorAgentSource, openIosReverse, persistExtra, phase, reverse, routed, runnerNote, shareProxy });
  const { closeControl, release, finalizeStop, failRunning } = createTeardown({ closeRoutes, releaseDevices, removeInstalledApp, root, setState });
  const { startSourceSync } = createSourceSync();
  const { restartDevServer, failOnExit, launchDevServer, hostProfile, startHostServer } = createDevServer({ adapter, failRunning, persist, phase, portConflict, reservePort, root, runProfileResolver, startSourceSync });
  const { linkProviders, relink } = createLinkedProjects({ failRunning, launchLinked, persist, persistExtra, phase, restartDevServer, root, sessions });
  const { startBranchObserver } = createBranchObserver({ buildCache, deviceRoute, hostFor, moveBridges, openRoutes, routed, runnerNote });
  const { startNativeLiveReload } = createLiveReloadRoute({ buildCache, deviceRoute, hostFor, hostProfile, moveBridges, openRoutes, routeExpired, shareProxy, startHostServer, watchDeviceReach });
  const { runNative } = createNativeRun({ appMonitorMs, artifactCollector, buildCache, checkScreen, closeControl, deviceBack, deviceHost, devices, emulatorDns, endPhase, failOnExit, firstScreenMs, hostProfile, installOptions, nativeBuilder, networkPollMs, networkRecheckMs, noteInstall, notePage, observeApp, packageReader, persist, persistExtra, phase, prepareControl, recordObserved, reportAppStatus, restartDevServer, root, routeKnown, runnerNote, setState, startBranchObserver, startHostServer, startNativeLiveReload, stop, takeDevice, watchLateFirstScreen });
  const { run } = createSessionRun({ bootDeviceEarly, catalog, closeRoutes, configurationResolver, contractLoader, endPhase, env, failOnExit, finalizeStop, fingerprintDependencies, inspectSource, installDependencies, launchDevServer, linkProviders, materializer, nodeInstaller, npmrcReader, persistExtra, phase, registryResolver, release, removeInstalledApp, root, runNative, runProfileResolver, runtimeResolver, secretBridge, sessions, setState, settleDeviceBoot, stageSource, startSourceSync, stepToolCause, stop });
  const { openDeviceOutside, closeDeviceOutside, startOver, restartDeviceOfSession, deviceWindow } = createDeviceWindow({ devices, sessions });

  async function start(input, { planDigest, id = randomUUID(), signal, install = false, onPhase } = {}) {
    checkRoot();
    if (env === process.env) await detectSystemProxy();
    requireCondition(input && typeof input === 'object' && !Array.isArray(input) &&
      typeof input.repositoryId === 'string' && isStageName(input.stage) &&
      ['web', 'android', 'ios'].includes(input.platform) && sessionName.test(id) && digest.test(planDigest) &&
      Object.keys(input).every(key =>
        ['repositoryId', 'stage', 'platform', 'variant', 'sourceMode', 'ref', 'branchSide', 'device', 'androidUser', 'links'].includes(key)), 'COMMAND_INVALID');
    requireCondition(input.links === undefined || (Array.isArray(input.links) && input.links.length <= 16 && input.links.every(link => typeof link?.repositoryId === 'string' && ['local', 'ref'].includes(link.sourceMode) && (link.sourceMode === 'ref' ? typeof link.ref === 'string' && link.ref !== '' : link.ref === undefined))), 'COMMAND_INVALID');
    // Snapshot prevents a caller mutating the RunIntent during asynchronous work.
    const intent = JSON.parse(JSON.stringify(input));
    signal?.throwIfAborted();
    const first = await planner(intent, { root, env, secretBridge, install, reuseShown: true });
    signal?.throwIfAborted();
    const proof = validatePlan(first, intent, planDigest);
    requireCondition(!sessions.has(id), 'RUNNER_BUSY');
    await mkdir(await ownedPath(root, 'sessions'), { recursive: true, mode: 0o700 });
    const sessionRoot = await ownedPath(root, `sessions/${id}`);
    try { await mkdir(sessionRoot, { mode: 0o700 }); }
    catch (error) { if (error.code === 'EEXIST') throw new RunnerError('RUNNER_BUSY'); throw error; }
    await mkdir(path.join(sessionRoot, 'receipts'), { mode: 0o700 });
    const entry = { id, root: sessionRoot, controller: new AbortController(), writes: Promise.resolve(),
      reservation: null, process: null, stopRequested: false, closing: null, install, onPhase,
      state: { schemaVersion: 3, owner: OWNER, id, repositoryId: intent.repositoryId, ...(install ? { install: true } : {}), ownsProcesses: false,
        stage: intent.stage, platform: intent.platform, variant: intent.variant,
        // Known from the first state, so a start that fails early still says which way it was started.
        sourceMode: intent.sourceMode ?? 'local', ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}),
        // What "Rodar de novo" repeats; the intent holds choices only, never config values.
        intent: Object.fromEntries(['repositoryId', 'stage', 'platform', 'variant', 'sourceMode', 'ref', 'branchSide', 'device', 'androidUser', 'links']
          .filter(key => intent[key] !== undefined).map(key => [key, intent[key]])),
        createdAt: new Date().toISOString(), commitSha: proof.commitSha,
        planDigest, state: 'READY', readiness: 'UNVERIFIED', appReady: 'UNVERIFIED',
        updatedAt: new Date().toISOString() } };
    sessions.set(id, entry);
    const abort = () => { entry.stopRequested = true; entry.stoppedByYou ||= signal?.reason?.message === STOPPED_BY_YOU; entry.controller.abort(); };
    signal?.addEventListener('abort', abort, { once: true });
    entry.detach = () => signal?.removeEventListener('abort', abort);
    try {
      await persist(entry);
      await setState(entry, 'STARTING');
      entry.control = await startControl(entry, () => stop(id).catch(() => {}));
      if (signal?.aborted) abort();
      entry.startPromise = run(entry, intent, proof).finally(async () => {
        if (['STOPPED', 'FAILED'].includes(entry.state.state)) await closeControl(entry);
      });
      return await entry.startPromise;
    } catch (error) {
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

  return { start, installBranch, stop, verify, stopAll, relink, openDeviceOutside, closeDeviceOutside, restartDevice: restartDeviceOfSession, deviceWindow, startOver, markAppReady, recordObserved, /** Boots a device the way a session does (an emulator gets the same DNS), for the agent and the screen alike. */ bootDevice: async (platform, device) => devices.ensureTarget(platform, device, { dnsServers: await emulatorDns({ platform }) }), /** The page connection the app's WebView shares with the recorder, when attached. */ agentOf: id => sessions.get(id)?.agent, peersOf: id => [...(sessions.get(id)?.livePeers ?? [])], pageOf: id => sessions.get(id)?.appObserver?.page?.(), /** The last address the app's page reported. */ pageUrl: id => sessions.get(id)?.pageUrl,
    /** Hears the app's WebView page attach and drop (it restarts); returns the way to stop listening. */
    watchPage(id, watcher) { const entry = sessions.get(id); if (!entry) return () => {}; (entry.pageWatchers ??= new Set()).add(watcher); return () => entry.pageWatchers.delete(watcher); },
    /** Every session this Runner holds, as last saved. */
    states: () => [...sessions.values()].flatMap(entry => entry.state ? [entry.state] : []),
    get(id) {
      const entry = sessions.get(id);
      return entry?.state && { ...entry.state, ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}), ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) };
    } };
}
