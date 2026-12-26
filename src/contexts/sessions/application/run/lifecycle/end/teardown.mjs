import { unlink } from 'node:fs/promises';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { removeTree } from '../../../../../../shared/files/content/raw-fs.mjs';
import { processesGone, stopProcesses } from '../../../../infrastructure/session-processes.mjs';

/** The end of a session: everything it held is released, once. */
export function createTeardown({ closeRoutes, releaseDevices, removeInstalledApp, root, setState }) {
  async function closeControl(entry) {
    const control = entry.control;
    if (!control) return;
    entry.control = null;
    await control.stop();
    try { await unlink(await ownedPath(entry.root, 'control.json', { existing: true })); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }

  async function release(entry) {
    clearInterval(entry.firstScreenTimer);
    clearTimeout(entry.pageLostTimer); entry.pageLostTimer = null;
    const observer = entry.appObserver; entry.appObserver = null; await observer?.stop().catch(() => {});
    const route = entry.hostRoute; entry.hostRoute = null; entry.interceptChannel = null; entry.routedUrl = null;
    if (entry.interceptWatcher) { entry.pageWatchers?.delete(entry.interceptWatcher); entry.interceptWatcher = null; }
    await route?.then(open => open?.stop()).catch(() => {});
    entry.appMonitor?.stop(); entry.appMonitor = null;
    await closeRoutes(entry);
    if (entry.live) { const live = entry.live; entry.live = null; await live.stop().catch(() => {}); }
    if (entry.reservation) {
      const reservation = entry.reservation;
      entry.reservation = null;
      await reservation.release();
    }
    await removeTree(await ownedPath(root, `sessions/${entry.id}/workspace`));
    for (const name of ['tool-home', 'tmp']) {
      await removeTree(await ownedPath(root, `sessions/${entry.id}/${name}`));
    }
    await releaseDevices(entry);
  }

  async function finalizeStop(entry) {
    if (entry.closing) return entry.closing;
    entry.closing = (async () => {
      if (entry.state.state === 'STOPPED') return entry.state;
      // What runs is ended even when this could not be written down: the end of the stop writes the state again.
      if (entry.state.state !== 'STOPPING') await setState(entry, 'STOPPING').catch(() => {});
      await closeRoutes(entry);
      try {
        // A retry reads what is left before asking the adapter again: a process that already died needs no second stop.
        const gone = entry.cleanupUncertain && await processesGone(entry.state);
        if (!gone && entry.process) {
          const exit = await entry.process.stop();
          requireCondition(exit?.status !== 'FAILED', 'PROCESS_STOP_FAILED');
        } else if (!gone && entry.cleanupUncertain) {
          await stopProcesses(entry.state.processOwner);
          requireCondition(await processesGone(entry.state), 'PROCESS_STOP_FAILED');
        }
        entry.cleanupUncertain = false;
        await removeInstalledApp(entry);
        await release(entry);
        await setState(entry, 'STOPPED', { reason: undefined, readiness: 'UNVERIFIED', appReady: 'UNVERIFIED' });
        await entry.swGroup?.flush(); await entry.observeStore?.close().catch(() => {}); entry.observeStore = undefined;
        entry.detach?.();
        await closeControl(entry);
        return entry.state;
      } catch (error) {
        entry.closing = null; // a stop that failed is tried again by the next one
        entry.cleanupUncertain = true;
        if (entry.state.state === 'STOPPING') await setState(entry, 'STOP_FAILED', { reason: 'PROCESS_STOP_FAILED' });
        throw error;
      }
    })();
    return entry.closing;
  }

  // A session that cannot go on frees everything it held and says why: the server exited, or a link switch could not restart it.
  function failRunning(entry, cleanupFailed, reason) {
    entry.exitCleanup = (async () => {
      entry.cleanupUncertain = cleanupFailed;
      try {
        if (!cleanupFailed) await release(entry);
        else await closeRoutes(entry);
        await closeControl(entry);
      } catch { entry.cleanupUncertain = true; }
      entry.detach?.();
      await setState(entry, 'FAILED', { reason: entry.cleanupUncertain ? 'PROCESS_STOP_FAILED' : reason, readiness: 'UNVERIFIED' });
    })();
    void entry.exitCleanup.catch(() => {});
  }

  return { closeControl, release, finalizeStop, failRunning };
}
