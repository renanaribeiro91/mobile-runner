import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { hostDescription, hostKey } from '../../../../../device-route/infrastructure/host/device-host.mjs';
import { sessionLogStore } from '../../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';

/** No LAN at all, or a LAN whose route a VPN diverts (the choice keeps the interface it found). */
const lanProblem = choice => choice.iface ? ['LAN_ROUTE_VIA_TUNNEL', errorMessages.LAN_ROUTE_VIA_TUNNEL] : ['DEVICE_LAN_MISSING', errorMessages.DEVICE_LAN_MISSING];

/** The code and message for why the device made no request, from the state of the network now; the generic advice only when nothing more is known. A cable never goes through the network: it has no network cause. */
export async function reachCause({ was, deviceHost, hostResolves }) {
  if (was?.kind === 'adb-reverse') return null;
  // The iPhone's tunnel never goes through the Mac's network either: silence there is the app's, or the tunnel's own (logged when it fails).
  if (was?.kind === 'ios-reverse') return ['DEVICE_NO_REQUESTS', errorMessages.DEVICE_NO_REQUESTS];
  const read = await deviceHost().catch(() => null);
  const now = read?.inconclusive ? null : read;
  if (now?.kind === 'none') return lanProblem(now);
  if (now && was && hostKey(now) !== hostKey(was)) return ['DEVICE_HOST_CHANGED', errorMessages.DEVICE_HOST_CHANGED];
  if (was?.kind === 'ipv6' && await hostResolves(was).catch(() => null) === false) return ['DEVICE_HOST_UNRESOLVED', errorMessages.DEVICE_HOST_UNRESOLVED];
  if (was?.kind === 'ipv6' && was.viaVpn) return ['DEVICE_NO_REQUESTS_VPN', errorMessages.DEVICE_NO_REQUESTS_VPN];
  return ['DEVICE_NO_REQUESTS', errorMessages.DEVICE_NO_REQUESTS];
}

/** Whether the device reaches this computer, and why not. */
export function createDeviceReach({ canTunnel = false, deviceHost, deviceReachMs, hostResolves }) {
  async function watchDeviceReach(entry, choice) {
    const note = (severity, code, message) => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id })
      .append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() }).catch(() => {});
    entry.noteReach = note;
    entry.hostChoice = choice;
    // An app that does not arrive through the network goes through the iPhone's tunnel: the watch of the session's address takes it there.
    const leaveLan = () => { if (entry.lanSilent) return; entry.lanSilent = true; void note('info', 'DEVICE_LAN_SILENT', errorMessages.DEVICE_LAN_SILENT); };
    if (choice.kind === 'none') await note('warn', ...lanProblem(choice));
    else await note('info', 'DEVICE_HOST_CHOSEN', `Caminho do aparelho até este computador: ${hostDescription(choice)}${choice.kind === 'ipv6' ? (choice.viaVpn ? ', porque a VPN deste computador desvia o IPv4 da rede local' : ', porque este computador não tem endereço IPv4 de rede local') : ''}.`);
    if (choice.kind === 'ipv6') void hostResolves(choice).then(resolves => resolves === false && (canTunnel ? leaveLan() : note('warn', 'DEVICE_HOST_UNRESOLVED', errorMessages.DEVICE_HOST_UNRESOLVED)));
    // The silence only counts from the moment the app opens on the device, never during the build.
    entry.armReachWarning = () => {
      const proxy = entry.liveProxy;
      setTimeout(async () => {
        if (entry.liveProxy !== proxy || proxy.requests() !== 0 || entry.recovering) return;
        if (canTunnel && !['adb-reverse', 'ios-reverse'].includes(entry.hostChoice.kind)) { leaveLan(); return; }
        void reachCause({ was: entry.hostChoice, deviceHost, hostResolves }).then(cause => cause && note('warn', ...cause));
      }, deviceReachMs).unref();
    };
  }

  return { watchDeviceReach };
}
