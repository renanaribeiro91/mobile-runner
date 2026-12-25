import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';
import { hostKey, watchDeviceHost } from '../../../../device-route/infrastructure/host/device-host.mjs';
import { forgetInstalledBuild } from '../../../../installs/infrastructure/installed-apps.mjs';
import { failureMessage } from '../../../domain/failure-message.mjs';
import { exclusive } from '../device/device-work.mjs';

const DEVICE_RESTARTS = {
  window: { start: 'Reiniciando o emulador com janela; o app é instalado de novo.', done: 'O emulador abriu com janela e o app voltou.' },
  headless: { start: 'Reiniciando o emulador sem janela; o app abre de novo.', done: 'O emulador voltou sem janela e o app abriu de novo.' },
  revive: { start: 'Ligando o aparelho de novo; o app abre de novo.', done: 'O aparelho ligou de novo e o app abriu.' },
};

/** What brings a running app back: the device restarted, the app started over, or the Mac on another network. Each one ends in `launch`, the same build and open of a start. */
export function createNativeRecovery({ closeControl, closeRoutes, deviceBack, devices, emulatorDns, hostFor, networkPollMs, networkRecheckMs, phase, restartDevServer, root }) {
  async function recovering(entry, work) {
    entry.recovering = true;
    try { return await work(); }
    finally { entry.recovering = false; }
  }

  // Every way of bringing the device back ends the same way as a device that answers again: the routes go to the device it is now, the control starts over and the window is told.
  async function deviceReturned(entry) {
    for (const port of entry.reversed?.keys() ?? []) entry.reversed.set(port, entry.state.device.id);
    await deviceBack(entry);
  }

  async function restartDevice(job, mode, launch) {
    const { entry, intent, signal } = job;
    const say = DEVICE_RESTARTS[mode];
    await phase(entry, 'DEVICE_REOPEN', say.start);
    entry.appMonitor?.stop();
    await closeControl(entry);
    const options = { signal, dnsServers: await emulatorDns(intent) };
    const { id } = entry.state.device;
    const restarted = intent.platform === 'ios' ? await devices.ensureTarget('ios', id, options)
      : mode === 'window' ? await devices.reopenEmulatorWithWindow(id, options) : await devices.restartEmulator(id, { ...options, avd: entry.avd, window: false });
    if (job.liveTarget) job.liveTarget = restarted;
    await launch(job.live);
    await deviceReturned(entry);
    await phase(entry, 'DEVICE_REOPEN', say.done);
  }

  // Starts the app from nothing on the device: the build of the session goes on again clean (what the device had is removed first) and opens, which is the same on Android, the Simulator and an iPhone.
  // The app leaves and comes back on purpose, so the monitor that reports a closed app waits until it is open again.
  async function startOver({ entry, intent, live }, launch) {
    entry.appMonitor?.stop();
    await forgetInstalledBuild(root, entry.state.device.id, entry.state.artifact.appId, intent.androidUser);
    await phase(entry, 'APP_START_OVER', 'Começando do zero: o app sai do aparelho e o desta sessão é instalado de novo.');
    entry.keptOnDevice = undefined;
    await launch(live);
    await deviceReturned(entry);
    const kept = entry.keptOnDevice;
    await phase(entry, 'APP_START_OVER', kept ? 'O app foi instalado por cima e abriu: você não permitiu apagar o que já estava no aparelho, e os dados dele ficaram.' : 'O app foi instalado de novo e abriu.');
    return { kept: kept ?? false };
  }

  async function moveToHost({ entry, live, observed }, next, wasLost, launch) {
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
    if (moved || wasLost) await launch(live && { ...live, ...fresh });
    await phase(entry, 'NETWORK_CHANGED', 'O app já usa o novo endereço do computador.');
  }

  /** The ways back of a session whose app is open. */
  function enableRecovery(job, launch) {
    const { entry, intent } = job;
    entry.restartEmulator = mode => recovering(entry, () => restartDevice(job, mode, launch));
    entry.startOver = () => recovering(entry, () => startOver(job, launch));
    if (!(job.live || job.observed) || !entry.rebindRoutes) return;
    entry.stopHostWatch = watchDeviceHost({ choose: () => hostFor(entry, intent, { id: entry.state.device.id, physical: true }), current: entry.hostChoice, pollMs: networkPollMs, recheckMs: networkRecheckMs,
      isBusy: () => entry.recovering || !isRunning(entry.state),
      onLost: () => entry.noteReach('info', 'DEVICE_HOST_LOST', errorMessages.DEVICE_HOST_LOST),
      onChange: async (next, { wasLost }) => {
        if (entry.stopRequested) return true;
        try { await exclusive(entry, 'network', () => recovering(entry, () => moveToHost(job, next, wasLost, launch))); entry.moveFailed = false; return true; }
        catch (error) {
          // Said once: it is tried again until it works.
          if (!entry.stopRequested && !entry.moveFailed) await entry.noteReach('info', 'DEVICE_HOST_RECOVERY_FAILED', `O app ainda não chegou ao novo endereço do computador. O Runner tenta de novo sozinho. Causa: ${failureMessage(error)}`);
          entry.moveFailed = true;
          return false;
        }
        // Stopped while the routes were being opened again: the ones that opened after the stop close here.
        finally { if (entry.stopRequested) await closeRoutes(entry); }
      } });
  }

  return { enableRecovery };
}
