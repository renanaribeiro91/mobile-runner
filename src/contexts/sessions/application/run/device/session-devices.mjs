import { seconds } from '../../../domain/elapsed.mjs';

/** The device of a session: turned on early, taken once and turned off when nobody uses it. */
export function createSessionDevices({ devices, emulatorDns, phase, prepareControl, sessions, whileConnected }) {
  /** Virtual devices the Runner turned on, by id: the person's own (already on, or on by their hand) and physical ones never enter. */
  const poweredByRunner = new Set();

  const ensureDevice = async (entry, intent, signal) => {
    entry.preparing = { platform: intent.platform, device: intent.device };
    try { return await prepareDevice(entry, intent, signal); } finally { entry.preparing = null; }
  };

  const prepareDevice = async (entry, intent, signal) => {
    const target = await whileConnected(entry, intent.platform, intent.device, async () => devices.ensureTarget(intent.platform, intent.device, { signal, dnsServers: await emulatorDns(intent) }));
    (entry.deviceIds ??= new Map()).set(target.id, { platform: intent.platform, asked: intent.device });
    if (target.booted) poweredByRunner.add(target.id);
    if (target.offline) await phase(entry, 'EMULATOR_OFFLINE', 'O emulador está sem acesso à internet e o app vai se ver offline. Confira a conexão deste computador (Wi-Fi, VPN ou proxy) e inicie de novo.', 'warn');
    return target;
  };

  /**
   * The device starts turning on as soon as the session starts, beside the dependencies and variables; the control warms the moment it exists.
   * A failure waits for the step that needs the device, where the session fails with the cause as it always did.
   */
  function bootDeviceEarly(entry, intent) {
    entry.bootAbort = new AbortController();
    const signal = AbortSignal.any([entry.controller.signal, entry.bootAbort.signal]);
    entry.deviceBoot = (async () => {
      if (!(await devices.listTargets(intent.platform).catch(() => [])).length) return null;
      const since = Date.now();
      await phase(entry, 'DEVICE_BOOT', 'Ligando o aparelho enquanto o app é preparado.');
      const target = await ensureDevice(entry, intent, signal);
      if (!entry.install) prepareControl(entry.id, intent.platform, target.id);
      await phase(entry, 'DEVICE_BOOT', `${target.name} pronto em ${seconds(since)}.`);
      return target;
    })();
    entry.deviceBoot.catch(() => {});
  }

  /** The device the early start turned on, once; any later ask, or no early start, turns it on as before. */
  async function takeDevice(entry, intent, signal) {
    const early = entry.deviceBoot;
    entry.deviceBoot = null;
    return (early && await early) || ensureDevice(entry, intent, signal);
  }

  /** A session that failed lets the early start end first, so a device it turned on is released with the session. */
  async function settleDeviceBoot(entry) {
    entry.bootAbort?.abort();
    await entry.deviceBoot?.catch(() => {});
  }

  /** A device being prepared has no id of its own yet: it is known by what the session asked for, and one that asked for none may get this one. */
  const isPreparing = (other, id, { platform, asked }) => other.preparing?.platform === platform && [undefined, '', id, asked].includes(other.preparing.device);

  /** A session ending turns off the virtual device the Runner turned on for it, unless another session still runs on it. */
  async function releaseDevices(entry) {
    for (const [id, use] of entry.deviceIds ?? []) {
      const shared = [...sessions.values()].some(other => other !== entry && !['STOPPED', 'FAILED', 'STOPPING', 'STOP_FAILED'].includes(other.state.state) && (other.deviceIds?.has(id) || isPreparing(other, id, use)));
      if (shared || !poweredByRunner.delete(id)) continue;
      await devices.shutdownTarget?.(use.platform, id).catch(() => {});
    }
    entry.deviceIds = null;
  }

  return { bootDeviceEarly, takeDevice, settleDeviceBoot, releaseDevices };
}
