import { monitorEventLoopDelay } from 'node:perf_hooks';
import { startAgentSocket } from '../../../contexts/agents/infrastructure/agent-socket.mjs';
import { releaseParkedAgents } from '../../../contexts/devices/infrastructure/ios/agent/lifecycle/wda-parking.mjs';
import { migrateDataDir } from '../../../contexts/housekeeping/infrastructure/data-migrations.mjs';
import { closeLogStores, sessionLogStore } from '../../../contexts/observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { listSessions, readSession } from '../../../contexts/sessions/application/store/session-store.mjs';
import { reconcileOrphanSessions } from '../../../contexts/sessions/application/store/session-recovery.mjs';
import { LIVE_STATES } from '../../../shared/domain/sessions/states/session-states.constants.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { acquireRunnerLock } from '../../../shared/files/locks/runner-lock.mjs';
import { childRegistry } from '../../../shared/process/execution/child/child-registry.mjs';
import { codeOf, failureOf } from '../requests/request-failure.mjs';
import { loopLagLimitMs } from './core-life.constants.mjs';

/** The life of the core: the lock on the data folder, the door for agents and the watch over its own delays. */
export function createCoreLife(core) {
  // Holding the lock makes this core the only owner, so live sessions on disk are orphans.
  let agentSocket = null;
  const lock = acquireRunnerLock(dataDir).then(async held => { await migrateDataDir(dataDir, { lock: held }); await reconcileOrphanSessions(dataDir); await childRegistry.reap(); await core.sessions.installer.recover(); agentSocket = await startAgentSocket({ dataDir, handle: core.agents.handleAgentRequest, failure: failureOf, onActivity: payload => core.window.emit('agents.activity', payload) }).catch(() => null); })
    .then(() => null, error => error);
  // The window learns the core is usable again (first start or after a crash restart).
  void lock.then(error => core.window.emit('core.ready', error ? { code: codeOf(error, 'RUNNER_IO_FAILURE') } : {}));
  // Housekeeping runs once the core is usable and never delays a session: what was unused for 30 days can be rebuilt.
  void lock.then(error => { if (!error) setTimeout(() => import('../../../contexts/housekeeping/application/cache/cache-prune.mjs').then(({ pruneCache }) => pruneCache({ maxAgeDays: 30 })).catch(() => {}).then(core.disk.cleanAutomatically), 60000).unref(); });
  const loopDelay = monitorEventLoopDelay({ resolution: 20 });
  loopDelay.enable();
  setInterval(() => {
    const lagMs = Math.round(loopDelay.percentile(99) / 1e6);
    loopDelay.reset();
    if (lagMs <= loopLagLimitMs) return;
    void listSessions(dataDir).then(sessions => Promise.all(sessions.filter(session => LIVE_STATES.has(session.state)).map(async session => {
      const { root } = await readSession(dataDir, session.id);
      if (!core.sessions.isLive(session.id)) return;
      await sessionLogStore({ sessionRoot: root, sessionId: session.id })
        .append({ channel: 'runner', severity: 'warn', code: 'CORE_EVENT_LOOP_LAG', message: 'O Runner ficou um tempo sem responder; a máquina pode estar sobrecarregada.', ts: new Date().toISOString() });
    }))).catch(() => {});
  }, 10000).unref();

  /** Closes everything this core opened, in the order that loses nothing: agents first, the logs and the child processes last. A step that fails never keeps the next ones from running. */
  async function shutdown() {
    const steps = [
      async () => { await agentSocket?.close(); agentSocket = null; },
      () => core.recordings.evidence.stopAll(),
      () => core.mirror.phoneMirror.stopAll(),
      () => core.mirror.receiver.stop(),
      () => { for (const sessionId of [...core.screens.screens.keys()]) core.screens.stopScreen(sessionId); },
      () => { for (const controller of core.sessions.starts.values()) controller.abort(); },
      () => core.sessions.shares.stopAll(),
      () => core.sessions.coordinator.stopAll(),
      () => core.control.controls.dropAll(),
      releaseParkedAgents,
      closeLogStores,
      () => childRegistry.reap(),
    ];
    const failures = [];
    for (const step of steps) try { await step(); } catch (error) { failures.push(error); }
    if (failures.length) throw failures[0];
  }

  return { lock, shutdown, agentActivity: () => agentSocket?.activity() ?? { active: false, sessions: [] } };
}
