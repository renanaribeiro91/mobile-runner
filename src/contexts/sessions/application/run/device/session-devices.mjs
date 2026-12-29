import { seconds } from '../../../domain/status/elapsed.mjs';

/** The device of a session: turned on early, taken once and turned off when nobody uses it. */
export function createSessionDevices({ devices, emulatorDns, persistExtra, phase, prepareControl, sessions, whileConnected }) {
  /** Virtual devices the Runner turned on, by id: the person's own (already on, or on by their hand) and physical ones never enter. */
  const poweredByRunner = new Set();
  /** Those left on for a session that was still preparing, by id. @type {Map<string, any>} */
  const heldForAnother = new Map();

  const ensureDevice = async (entry, intent, signal) => {
    entry.preparing = { platform: intent.platform, device: intent.device };
    try { return await prepareDevice(entry, intent, signal); } finally { entry.preparing = null; await releaseHeld(); }
  };

  const prepareDevice = async (entry, intent, signal) => {
    const target = await whileConnected(entry, intent.platform, intent.device, async () => devices.ensureTarget(intent.platform, intent.device, { signal, dnsServers: await emulatorDns(intent) }));
    (entry.deviceIds ??= new Map()).set(target.id, { platform: intent.platform, asked: intent.device, name: target.name });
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
      if (!entry.install) {
        prepareControl(entry.id, intent.platform, target.id);
        // Seen from now on, while the app is still being made.
        await persistExtra(entry, { readyDevice: { id: target.id, name: target.name } });
      }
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
  const isPreparing = (other, id, { platform, asked, name }) => other.preparing?.platform === platform && [undefined, '', id, asked, `avd:${name}`].includes(other.preparing.device);

  /** Turns off a device the Runner turned on, unless another session runs on it or may be about to. */
  async function releaseDevice(entry, id, use) {
    heldForAnother.delete(id);
    if (!poweredByRunner.has(id)) return;
    const others = [...sessions.values()].filter(other => other !== entry && !['STOPPED', 'FAILED', 'STOPPING', 'STOP_FAILED'].includes(other.state.state));
    if (others.some(other => other.deviceIds?.has(id))) return;
    if (others.some(other => isPreparing(other, id, use))) { heldForAnother.set(id, use); return; }
    poweredByRunner.delete(id);
    await devices.shutdownTarget?.(use.platform, id).catch(() => {});
  }

  /** The session a device was left on for failed or took another one: the device goes off then. */
  async function releaseHeld() { for (const [id, use] of [...heldForAnother]) await releaseDevice(null, id, use); }

  /** A session ending turns off the virtual device the Runner turned on for it, unless another session still runs on it. */
  async function releaseDevices(entry) {
    for (const [id, use] of entry.deviceIds ?? []) await releaseDevice(entry, id, use);
    entry.deviceIds = null;
  }

  return { bootDeviceEarly, takeDevice, settleDeviceBoot, releaseDevices };
}
