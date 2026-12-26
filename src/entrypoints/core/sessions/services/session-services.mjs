import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readInstallable } from '../../../../contexts/build/infrastructure/native/capacitor/package-info.mjs';
import { createShares } from '../../../../contexts/device-route/application/share.mjs';
import { nativeDevices } from '../../../../contexts/devices/infrastructure/inventory/list/devices.mjs';
import { createInstaller } from '../../../../contexts/installs/application/install-app.mjs';
import { publicSession } from '../../../../contexts/sessions/application/view/public-session.mjs';
import { createSessionCoordinator } from '../../../../contexts/sessions/application/start/start-session.mjs';
import { planner } from '../../../shared/planner.mjs';
import { isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { LIVE_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { createSessionAnnouncer } from '../announcements/session-announcements.mjs';
import { createSessionPlanning } from '../start/session-planning.mjs';
import { createSessionStarts } from '../start/session-starts.mjs';
import { createSessionStop } from '../stop/session-stop.mjs';

/** The sessions of this core: planned, started, announced and removed. */
export function createSessionServices(core) {
  const planSessionIntent = createSessionPlanning(core);
  const confirmReplace = (request, signal) => core.window.actionApprovals.confirm({ op: 'replace_app', app: request.appId, device: request.deviceName ?? request.device, source: request.source }, { signal });
  const coordinator = createSessionCoordinator({ planner, secretBridge: core.window.secretBridge, confirmReplace,
    prepareControl: core.control.prepareControl, openIosReverse: core.iphoneAgent.openIosReverse,
    onDeviceBack: sessionId => core.screens.reconnectDevice(sessionId), onLocation: sessionId => core.window.emit('session.page', { sessionId }), onStep: (id, step) => core.recordings.stepRecorder.note(id, step), onChange: id => { const live = coordinator.get(id); if (live?.appStatus === 'CLOSED') core.recordings.stepRecorder.note(id, { action: 'closed' }); if (live) announcer.emitSession(publicSession(live)); }, inspectorAgentSource: () => readFile(path.join(core.inspection.inspectorDir, 'agent/chobitsu.js'), 'utf8'),
    startLinked: async intent => {
      const report = await planSessionIntent(intent);
      if (report.status !== 'READY') throw Object.assign(new Error(), { code: report.items.find(item => !['ok', 'warn'].includes(item.status))?.code ?? 'PREFLIGHT_NOT_READY' });
      return starts.launchSession(intent, report.planDigest);
    } });
  const installer = createInstaller({ confirmReplace, root: dataDir, devices: nativeDevices, readPackage: readInstallable, coordinator, plan: planSessionIntent, emit: message => process.parentPort.postMessage(message) });
  const shares = createShares();
  const announcer = createSessionAnnouncer(core, { sessionOf: sessionId => coordinator.get(sessionId) });
  const { battery, emitSession } = announcer;
  const starts = createSessionStarts(core, { coordinator, emitSession });
  const { starting, identityContext, startSession } = starts;
  const stopNow = createSessionStop(core, { coordinator, shares, starts: starts.starts, emitSession });
  /** A session this core still runs: a released one never gets its log writer back. */
  const isLive = sessionId => LIVE_STATES.has(coordinator.get(sessionId)?.state);
  /** Deletes ended sessions the one way everywhere: a session this core holds uncertain is read again by the core itself first, and a start refused in memory goes too. */
  async function removeSessionRecords(sessionIds) {
    for (const id of sessionIds) if (isUncertain(coordinator.get(id) ?? {})) await coordinator.verify(id).catch(() => {});
    core.disk.estimates.clear();
    const result = await (await import('../../../../contexts/housekeeping/application/sessions/remove-sessions.mjs')).removeSessions({ sessionIds });
    const listed = new Set([...result.removed, ...result.kept.map(item => item.id)]);
    for (const id of sessionIds) if (!starts.starts.has(id) && starting.delete(id) && !listed.has(id)) result.removed.push(id);
    return result;
  }

  return { isLive, coordinator, starting, installer, removeSessionRecords, identityContext, battery, planSessionIntent, emitSession, startSession, shares, starts: starts.starts, stopNow };
}
