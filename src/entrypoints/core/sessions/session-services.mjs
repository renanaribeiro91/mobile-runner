import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readInstallable } from '../../../contexts/build/infrastructure/native/package-info.mjs';
import { createShares } from '../../../contexts/device-route/application/share.mjs';
import { createBatteryNotice } from '../../../contexts/devices/application/connection/battery-notice.mjs';
import { androidBattery, iosBattery } from '../../../contexts/devices/domain/control/battery.mjs';
import { adbRunner } from '../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { nativeDevices } from '../../../contexts/devices/infrastructure/inventory/devices.mjs';
import { isPhysicalIos } from '../../../contexts/devices/infrastructure/ios/device/devicectl.mjs';
import { createInstaller } from '../../../contexts/installs/application/install-app.mjs';
import { publicSession } from '../../../contexts/sessions/application/public-session.mjs';
import { checkedAlsoStop } from '../../../contexts/sessions/application/session-links.mjs';
import { stopSession } from '../../../contexts/sessions/application/session-stop.mjs';
import { createSessionCoordinator } from '../../../contexts/sessions/application/start-session.mjs';
import { STOPPED_BY_YOU } from '../../../contexts/sessions/domain/stop-reason.constants.mjs';
import { planner } from '../../planner.mjs';
import { isRunning, isUncertain } from '../../../shared/domain/sessions/session-states.mjs';
import { LIVE_STATES } from '../../../shared/domain/sessions/session-states.constants.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';

/** The sessions of this core: planned, started, announced and removed. */
export function createSessionServices(core) {
  const confirmReplace = (request, signal) => core.window.actionApprovals.confirm({ op: 'replace_app', app: request.appId, device: request.deviceName ?? request.device, source: request.source }, { signal });
  const coordinator = createSessionCoordinator({ planner, secretBridge: core.window.secretBridge, confirmReplace,
    prepareControl: core.control.prepareControl, openIosReverse: core.iphoneAgent.openIosReverse,
    onDeviceBack: sessionId => core.screens.reconnectDevice(sessionId), onLocation: sessionId => core.window.emit('session.page', { sessionId }), onStep: (id, step) => core.recordings.stepRecorder.note(id, step), onChange: id => { const live = coordinator.get(id); if (live?.appStatus === 'CLOSED') core.recordings.stepRecorder.note(id, { action: 'closed' }); if (live) emitSession(publicSession(live)); }, inspectorAgentSource: () => readFile(path.join(core.inspection.inspectorDir, 'agent/chobitsu.js'), 'utf8'),
    startLinked: async intent => {
      const report = await planSessionIntent(intent);
      if (report.status !== 'READY') throw Object.assign(new Error(), { code: report.items.find(item => !['ok', 'warn'].includes(item.status))?.code ?? 'PREFLIGHT_NOT_READY' });
      return launchSession(intent, report.planDigest);
    } });
  const installer = createInstaller({ confirmReplace, root: dataDir, devices: nativeDevices, readPackage: readInstallable, coordinator, plan: planSessionIntent, emit: message => process.parentPort.postMessage(message) });
  const shares = createShares();
  const starts = new Map();
  /** A session this core still runs: a released one never gets its log writer back. */
  const isLive = sessionId => LIVE_STATES.has(coordinator.get(sessionId)?.state);
  /** Deletes ended sessions the one way everywhere: a session this core holds uncertain is read again by the core itself first, and a start refused in memory goes too. */
  async function removeSessionRecords(sessionIds) {
    for (const id of sessionIds) if (isUncertain(coordinator.get(id) ?? {})) await coordinator.verify(id).catch(() => {});
    core.disk.estimates.clear();
    const result = await (await import('../../../contexts/housekeeping/application/remove-sessions.mjs')).removeSessions({ sessionIds });
    const listed = new Set([...result.removed, ...result.kept.map(item => item.id)]);
    for (const id of sessionIds) if (!starts.has(id) && starting.delete(id) && !listed.has(id)) result.removed.push(id);
    return result;
  }
  const battery = createBatteryNotice({ tell: (sessionId, text) => void core.notes.noticeInSession(sessionId, 'DEVICE_BATTERY_LOW', text), read: async sessionId => {
    const { platform, device } = coordinator.get(sessionId) ?? {};
    if (platform === 'android' && device?.id && !device.id.startsWith('emulator-')) return androidBattery(String(await adbRunner(device.id)(['shell', 'dumpsys', 'battery'])));
    // Only an agent already open is asked: the battery is never a reason to open it on the phone.
    if (platform === 'ios' && isPhysicalIos(device?.id) && (core.iphoneAgent.tunnels.has(sessionId) || core.control.engaged.has(sessionId))) return iosBattery(await (await core.iphoneAgent.sessionWda.get(sessionId)?.wda.ready())?.battery());
    return undefined;
  } });
  const emitSession = payload => {
    if (isRunning(payload)) void battery.check(payload.id);
    else if (payload?.state) battery.forget(payload.id);
    core.disk.estimates.clear();
    if (payload?.state === 'STOPPED') void core.disk.cleanAutomatically();
    if (['STOPPING', 'STOPPED', 'FAILED'].includes(payload?.state)) { void core.control.releasePrepared(payload.id)?.catch(() => {}); core.iphoneAgent.sessionWda.delete(payload.id); core.iphoneAgent.tunnels.delete(payload.id); core.control.engaged.delete(payload.id); core.control.agentChoice.delete(payload.id); core.adapters.mirrors.delete(payload.id); core.logs.origins.delete(payload.id); }
    if (payload?.state && !isRunning(payload)) { core.screens.wantedScreens.delete(payload.id); core.screens.stopScreen(payload.id); void core.control.controls.drop(payload.id); void core.inspection.inspector.close(payload.id).catch(() => {}); core.inspection.watchedPages.get(payload.id)?.(); core.inspection.watchedPages.delete(payload.id); }
    core.window.emit('session.changed', payload);
  };
  /** Starts in the background and answers at once; progress arrives as session.changed events. */
  // Accepted sessions are listed from the moment they are accepted, before their first state reaches disk.
  const starting = new Map();
  /** The intents of the sessions still being accepted, so a second start sees them before they reach the disk. */
  const startingIntents = new Map();
  /** Identical starts in the same instant share one answer: the check and the launch of a key are one step. */
  const pendingStarts = new Map();
  /** A session identical to one in progress is not started again: the one in progress is the answer, and `existing` says so. */
  async function startSession(intent, planDigest, by = 'person') {
    const { findIdenticalSession, intentKey } = await import('../../../contexts/sessions/application/identical-session.mjs');
    const key = intentKey(intent);
    const pending = pendingStarts.get(key);
    if (pending) return pending.then(started => ({ ...started, existing: true }));
    const attempt = (async () => {
      const existing = await findIdenticalSession(dataDir, intent, identityContext()).catch(() => null);
      if (existing) return { ...existing, existing: true };
      const { id, ready } = launchSession(intent, planDigest);
      if (by === 'agent') void ready.then(() => core.notes.startNote(id, intent), () => {});
      return { id, state: 'STARTING' };
    })().finally(() => pendingStarts.delete(key));
    pendingStarts.set(key, attempt);
    return attempt;
  }
  /** What an identical-session check also looks at: the accepted sessions the disk does not list yet, and the state a live one holds now. */
  const identityContext = () => ({ also: [...starting.values()].flatMap(accepted => startingIntents.has(accepted.id)
    ? [{ ...accepted, intent: startingIntents.get(accepted.id) }] : []), liveState: id => coordinator.get(id)?.state });
  /** `ready` settles when the session is up (or its start failed); the window follows the same outcome through session.changed. */
  function launchSession(intent, planDigest) {
    const sessionId = randomUUID();
    const controller = new AbortController();
    starts.set(sessionId, controller);
    const accepted = { id: sessionId, state: 'STARTING', repositoryId: intent.repositoryId, stage: intent.stage, platform: intent.platform,
      variant: intent.variant ?? '', sourceMode: intent.sourceMode ?? 'local', ...(intent.sourceMode === 'ref' ? { ref: intent.ref } : {}), createdAt: new Date().toISOString() };
    starting.set(sessionId, accepted);
    startingIntents.set(sessionId, intent);
    emitSession(accepted);
    const ready = new Promise(resolve => setImmediate(resolve)).then(() => coordinator.start(intent, { id: sessionId, planDigest, signal: controller.signal }));
    void ready.then(
      session => { starting.delete(sessionId); emitSession(publicSession(session)); },
      error => {
        const failed = { ...accepted, state: coordinator.get(sessionId)?.state ?? (controller.signal.aborted ? 'STOPPED' : 'FAILED'),
          reason: /^[A-Z][A-Z0-9_]{2,100}$/.test(error?.code ?? '') ? error.code : 'SESSION_START_FAILED' };
        // A start refused before anything was saved stays listed with its reason; a saved session is listed from disk instead.
        starting.set(sessionId, failed);
        emitSession(failed);
      },
    ).finally(() => { starts.delete(sessionId); startingIntents.delete(sessionId); });
    return { id: sessionId, ready };
  }
  async function planSessionIntent(intent, options = {}) {
    const report = await planner(intent, { secretBridge: core.window.secretBridge, ...options });
    if (!report || !['READY', 'BLOCKED', 'INCOMPLETE'].includes(report.status) ||
        !Array.isArray(report.items) || (report.status === 'READY'
          ? typeof report.planDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(report.planDigest)
          : report.planDigest !== null && (typeof report.planDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(report.planDigest)))) {
      throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' });
    }
    const commitSha = report.evidence?.commitSha;
    return { status: report.status, items: report.items, planDigest: report.planDigest, pipeline: report.pipeline ?? null, ...(report.running ? { running: report.running } : {}),
      ...(typeof commitSha === 'string' && /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(commitSha) ? { commitSha } : {}) };
  }

  /** Stops a session: its screen, its recording and its link go first, then the app and its server. */
  async function stopNow(sessionId, alsoStop = []) {
    // Providers stop only when asked, and only the ones this session links and nobody else still uses.
    const others = await checkedAlsoStop(dataDir, sessionId, alsoStop);
    core.screens.stopScreen(sessionId);
    await core.control.controls.drop(sessionId);
    await core.recordings.evidence.stopAll(sessionId);
    await shares.stop(sessionId);
    let result;
    const controller = starts.get(sessionId);
    if (controller) controller.abort(new DOMException(STOPPED_BY_YOU, 'AbortError'));
    if (controller) result = { id: sessionId, state: 'STOPPING' };
    else if (coordinator.get(sessionId)) {
      void coordinator.stop(sessionId, { byYou: true }).then(
        session => emitSession(publicSession(session)),
        () => emitSession({ id: sessionId, state: coordinator.get(sessionId)?.state ?? 'STOPPING', reason: 'PROCESS_STOP_FAILED' }),
      );
      result = { id: sessionId, state: 'STOPPING' };
    }
    else result = publicSession(await stopSession(dataDir, sessionId));
    emitSession(result);
    for (const id of others) await stopNow(id);
    return result;
  }

  return { isLive, coordinator, starting, installer, removeSessionRecords, identityContext, battery, planSessionIntent, emitSession, startSession, shares, starts, stopNow };
}
