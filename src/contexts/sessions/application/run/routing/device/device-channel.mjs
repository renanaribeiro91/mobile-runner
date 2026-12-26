import { setTimeout as delay } from 'node:timers/promises';
import { IOS_REVERSE } from '../../../../../device-route/infrastructure/host/device-host.constants.mjs';
import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { TUNNEL_CLOSE_MS, TUNNEL_RETRY_MS, TUNNEL_MAX_RETRY_MS } from './device-routes.constants.mjs';

/** The channel between the device and this computer: adb reverse, the iPhone's tunnel or the network. */
export function createDeviceChannel({ deviceHost, openIosReverse, phase, reverse, runnerNote }) {
  /**
   * Where the device reaches this Mac: null for a Simulator (it shares the Mac's network), adb reverse for every Android. A physical iPhone goes over the LAN while it works;
   * its tunnel takes over when no address of the network reaches it or when the app never arrived through the one chosen (`lanSilent`), and stays: it depends on no network.
   */
  async function hostFor(entry, intent, target) {
    if (intent.platform === 'android') return deviceHost({ usb: true });
    if (!target.physical) return null;
    if (entry.hostChoice?.kind === 'ios-reverse') return entry.hostChoice;
    if (entry.lanSilent && await iosReverseOf(entry, target)) return IOS_REVERSE;
    return deviceHost({ reverse: () => iosReverseOf(entry, target) });
  }

  /** The session's tunnel to the iPhone, opened once: the agent starts for it (built the first time). When it cannot run the log says why, once, and it is tried again later, waiting longer each time. */
  async function iosReverseOf(entry, target) {
    if (!openIosReverse || entry.stopRequested || Date.now() < (entry.tunnelRetryAt ?? 0)) return false;
    entry.iosReverse ??= (async () => {
      if (!entry.tunnelFailures) await phase(entry, 'DEVICE_TUNNEL', 'Abrindo o túnel do iPhone até este computador pelo agente do aparelho (na primeira vez o agente é compilado, o que leva alguns minutos).');
      return openIosReverse(entry.id, target.id, { onState: state => void runnerNote(entry, state === 'down' ? 'warn' : 'info', state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK', errorMessages[state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK']) });
    })().catch(async error => {
      const reason = error?.details?.reason ?? error?.code ?? '', failures = entry.tunnelFailures ?? 0;
      entry.iosReverse = null;
      entry.tunnelFailures = failures + 1;
      entry.tunnelRetryAt = Date.now() + Math.min(TUNNEL_RETRY_MS * 2 ** failures, TUNNEL_MAX_RETRY_MS);
      if (!failures) await runnerNote(entry, 'warn', 'IOS_REVERSE_UNAVAILABLE', `${errorMessages.IOS_REVERSE_UNAVAILABLE}${reason ? ` Motivo: ${reason}.` : ''}`);
      return null;
    });
    return Boolean(await entry.iosReverse);
  }

  /** A port of this Mac made reachable from the device over the channel of its route (adb reverse, the iPhone's tunnel); the undo, or null when the route is the network. */
  async function deviceRoute(entry, target, choice, port) {
    if (choice?.kind === 'adb-reverse') return reverse(entry, target.id, port);
    if (choice?.kind === 'ios-reverse') return (await entry.iosReverse).add(port);
    return null;
  }

  async function closeTunnel(entry) {
    const tunnel = entry.iosReverse; entry.iosReverse = null;
    // A tunnel still being opened (its agent may be building) closes when it is ready, without holding the end of the session.
    await Promise.race([Promise.resolve(tunnel).then(open => open?.close()).catch(() => {}), delay(TUNNEL_CLOSE_MS, undefined, { ref: false })]);
  }

  return { hostFor, deviceRoute, closeTunnel };
}
